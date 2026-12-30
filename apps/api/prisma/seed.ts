import "dotenv/config";
import { demoEmails } from "../src/config/demo.js";
import crypto from "crypto";
import argon2 from "argon2";
import { PrismaClient, RoleKey, TicketPriority, TicketStatus } from "@prisma/client";

const prisma = new PrismaClient();



function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// Production reseeding is disabled. A new operator-supplied ID rotates only
// the original verified demo accounts, once, without changing any place data.
async function rotateDemoPasswords() {
  const id = process.env.DEMO_ROTATION_ID;
  if (!id) return;
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password || password.length < 16) throw new Error("Missing demo credential");
  const marker = { action: "DEMO_PASSWORD_ROTATION", entityType: "DemoAccounts", entityId: id };
  if (await prisma.auditLog.findFirst({ where: marker })) return;
  const hash = await argon2.hash(password, { type: argon2.argon2id });
  await prisma.$transaction(async tx => {
    if (await tx.auditLog.findFirst({ where: marker })) return;
    const users = await tx.user.findMany({
      where: {
        email: { in: demoEmails }, emailVerifiedAt: { not: null },
        memberships: { some: { organization: { slug: "bit-pune" } } },
      },
      select: { id: true },
    });
    if (users.length !== demoEmails.length) throw new Error("Unexpected demo account set");
    const ids = { in: users.map(user => user.id) };
    await tx.user.updateMany({ where: { id: ids }, data: {
      passwordHash: hash, failedLoginCount: 0, lockedUntil: null,
    } });
    await tx.refreshToken.updateMany({
      where: { userId: ids, revokedAt: null }, data: { revokedAt: new Date() },
    });
    await tx.passwordResetToken.updateMany({
      where: { userId: ids, usedAt: null }, data: { usedAt: new Date() },
    });
    await tx.auditLog.create({ data: marker });
  }, { isolationLevel: "Serializable" });
}

async function main() {
  if (process.env.NODE_ENV === "production" && await prisma.user.count()) return rotateDemoPasswords();
  const DEMO_PASSWORD=process.env.SEED_DEMO_PASSWORD;
  const joinCode=process.env.SEED_JOIN_CODE?.trim().toUpperCase().slice(0, 40);
  if(!DEMO_PASSWORD || DEMO_PASSWORD.length<12 || !joinCode || joinCode.length<3)
    throw new Error("Set SEED_DEMO_PASSWORD and SEED_JOIN_CODE before seeding a disposable database.");
  console.log("Seeding CampusFix demo database (idempotent)...");

  // 1. Seed Roles & Permissions
  const roleDefs: Array<{ key: RoleKey; name: string; description: string }> = [
    { key: "STUDENT", name: "Student / Resident", description: "Report, track, verify, reopen, and rate own issues." },
    { key: "TECHNICIAN", name: "Technician", description: "Accept assigned work orders, update progress, upload proof." },
    { key: "FACILITY_MANAGER", name: "Facility Manager", description: "Manage org tickets, SLA policies, assignments, analytics." },
    { key: "ORG_ADMIN", name: "Organization Admin", description: "Manage org settings, buildings, QR codes, users, and assets." },
    { key: "SUPER_ADMIN", name: "Super Admin", description: "Manage multiple organizations and platform health." },
  ];

  const roleMap = new Map<RoleKey, string>();
  for (const r of roleDefs) {
    const rec = await prisma.role.upsert({
      where: { key: r.key },
      update: { name: r.name, description: r.description },
      create: r,
    });
    roleMap.set(r.key, rec.id);
  }

  const permKeys = [
    "tickets.create",
    "tickets.read.own",
    "tickets.read.org",
    "tickets.assign",
    "tickets.resolve",
    "locations.manage",
    "qr.manage",
    "assets.manage",
    "sla.manage",
    "analytics.read",
    "audit.read",
    "platform.admin",
  ];
  const permMap = new Map<string, string>();
  for (const key of permKeys) {
    const rec = await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, description: `Permission for ${key}` },
    });
    permMap.set(key, rec.id);
  }

  const rolePerms: Record<RoleKey, string[]> = {
    STUDENT: ["tickets.create", "tickets.read.own"],
    TECHNICIAN: ["tickets.resolve"],
    FACILITY_MANAGER: [
      "tickets.read.org",
      "tickets.assign",
      "tickets.resolve",
      "locations.manage",
      "assets.manage",
      "sla.manage",
      "analytics.read",
      "audit.read",
    ],
    ORG_ADMIN: [
      "tickets.read.org",
      "tickets.assign",
      "tickets.resolve",
      "locations.manage",
      "qr.manage",
      "assets.manage",
      "sla.manage",
      "analytics.read",
      "audit.read",
    ],
    SUPER_ADMIN: permKeys,
  };

  for (const [roleKey, keys] of Object.entries(rolePerms) as Array<[RoleKey, string[]]>) {
    const roleId = roleMap.get(roleKey)!;
    for (const k of keys) {
      const permissionId = permMap.get(k)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        update: {},
        create: { roleId, permissionId },
      });
    }
  }

  // 2. Demo Organization (plus a second pending org to demonstrate multi-tenancy)
  const demoOrg = await prisma.organization.upsert({
    where: { slug: "bit-pune" },
    update: {},
    create: {
      name: "Bharat Institute of Technology (Demo)",
      slug: "bit-pune",
      joinCode,
      city: "Pune",
      state: "Maharashtra",
      contactEmail: "facilities@bit-demo.campusfix.example",
      plan: "CAMPUS_PRO",
      status: "ACTIVE",
    },
  });

  await prisma.organization.upsert({
    where: { slug: "north-campus-college" },
    update: {},
    create: {
      name: "North Campus Engineering College (Demo)",
      slug: "north-campus-college",
      joinCode: crypto.randomBytes(6).toString("hex").toUpperCase(),
      city: "Jaipur",
      state: "Rajasthan",
      contactEmail: "admin@ncec-demo.campusfix.example",
      plan: "STANDARD",
      status: "ACTIVE",
    },
  });

  // 3. Departments
  const deptDefs = [
    { name: "Plumbing & Water Supply", code: "PLUMB", description: "Pipes, taps, washrooms, water coolers" },
    { name: "Electrical & Lighting", code: "ELEC", description: "Switches, wiring, fans, panels" },
    { name: "IT & Campus Network", code: "IT", description: "Wi-Fi, LAN, projectors, computers" },
    { name: "HVAC & Air Conditioning", code: "HVAC", description: "AC units, chillers, ventilation" },
    { name: "Housekeeping & Sanitation", code: "HK", description: "Cleaning, washroom hygiene, waste" },
    { name: "Civil & Furniture", code: "CIVIL", description: "Doors, benches, walls, elevators" },
  ];
  const deptMap = new Map<string, string>();
  for (const d of deptDefs) {
    const rec = await prisma.department.upsert({
      where: { organizationId_code: { organizationId: demoOrg.id, code: d.code } },
      update: { name: d.name },
      create: { organizationId: demoOrg.id, ...d },
    });
    deptMap.set(d.code, rec.id);
  }

  // 4. Ticket Categories
  const catDefs = [
    { name: "Plumbing & Water Leakage", slug: "plumbing-water", dept: "PLUMB" },
    { name: "Electrical & Lighting", slug: "electrical", dept: "ELEC" },
    { name: "Wi-Fi & Network / IT", slug: "network-it", dept: "IT" },
    { name: "Air Conditioning & HVAC", slug: "hvac-ac", dept: "HVAC" },
    { name: "Cleaning & Sanitation", slug: "cleaning-sanitation", dept: "HK" },
    { name: "Furniture & Infrastructure", slug: "furniture-civil", dept: "CIVIL" },
    { name: "Laboratory Equipment", slug: "lab-equipment", dept: "ELEC" },
    { name: "Security & Safety", slug: "security-safety", dept: "CIVIL" },
  ];
  const catMap = new Map<string, string>();
  for (const c of catDefs) {
    const rec = await prisma.ticketCategory.upsert({
      where: { organizationId_slug: { organizationId: demoOrg.id, slug: c.slug } },
      update: { name: c.name, departmentId: deptMap.get(c.dept) },
      create: {
        organizationId: demoOrg.id,
        name: c.name,
        slug: c.slug,
        departmentId: deptMap.get(c.dept),
      },
    });
    catMap.set(c.slug, rec.id);
  }

  // 5. Default SLA Policies
  const existingPolicies = await prisma.slaPolicy.count({ where: { organizationId: demoOrg.id } });
  if (existingPolicies === 0) {
    await prisma.slaPolicy.createMany({
      data: [
        { organizationId: demoOrg.id, priority: "CRITICAL", acknowledgementMinutes: 15, resolutionMinutes: 240, workingHoursOnly: false },
        { organizationId: demoOrg.id, priority: "HIGH", acknowledgementMinutes: 60, resolutionMinutes: 720, workingHoursOnly: false },
        { organizationId: demoOrg.id, priority: "MEDIUM", acknowledgementMinutes: 240, resolutionMinutes: 1440, workingHoursOnly: true },
        { organizationId: demoOrg.id, priority: "LOW", acknowledgementMinutes: 1440, resolutionMinutes: 4320, workingHoursOnly: true },
      ],
    });
  }

  // 6. Demo Users (5 roles — synthetic only, Argon2id hashed)
  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });

  const userDefs: Array<{
    email: string;
    fullName: string;
    role: RoleKey;
    dept?: string;
    isPlatformAdmin?: boolean;
  }> = [
    { email: "student@campusfix.demo", fullName: "Aarav Sharma (Demo Student)", role: "STUDENT" },
    { email: "student2@campusfix.demo", fullName: "Priya Nair (Demo Student)", role: "STUDENT" },
    { email: "tech@campusfix.demo", fullName: "Ramesh Yadav (Plumbing Tech)", role: "TECHNICIAN", dept: "PLUMB" },
    { email: "tech.elec@campusfix.demo", fullName: "Suresh Kumar (Electrical Tech)", role: "TECHNICIAN", dept: "ELEC" },
    { email: "manager@campusfix.demo", fullName: "Meera Deshmukh (Facility Manager)", role: "FACILITY_MANAGER" },
    { email: "admin@campusfix.demo", fullName: "Dr. Rajesh Kulkarni (Org Admin)", role: "ORG_ADMIN" },
    { email: "superadmin@campusfix.demo", fullName: "Platform Super Admin (Demo)", role: "SUPER_ADMIN", isPlatformAdmin: true },
  ];

  const userMap = new Map<string, string>();
  for (const u of userDefs) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        email: u.email,
        fullName: u.fullName,
        passwordHash,
        status: "ACTIVE",
        emailVerifiedAt: new Date(),
        isPlatformAdmin: Boolean(u.isPlatformAdmin),
      },
    });
    userMap.set(u.email, user.id);

    await prisma.organizationMembership.upsert({
      where: { organizationId_userId: { organizationId: demoOrg.id, userId: user.id } },
      update: {},
      create: {
        organizationId: demoOrg.id,
        userId: user.id,
        roleId: roleMap.get(u.role)!,
        departmentId: u.dept ? deptMap.get(u.dept) : undefined,
      },
    });
  }

  // 7. Buildings, Floors, Rooms, Assets & QR Codes
  const buildingDefs = [
    { name: "Main Building", code: "MAIN", type: "ADMIN", floors: ["Ground Floor", "Floor 1"] },
    { name: "Academic Block A", code: "BLK-A", type: "ACADEMIC", floors: ["Ground Floor", "Floor 1", "Floor 2"] },
    { name: "Academic Block B", code: "BLK-B", type: "ACADEMIC", floors: ["Ground Floor", "Floor 1"] },
    { name: "Hostel A", code: "HST-A", type: "HOSTEL", floors: ["Floor 1", "Floor 2", "Floor 3"] },
    { name: "Hostel B", code: "HST-B", type: "HOSTEL", floors: ["Floor 1", "Floor 2"] },
    { name: "Central Library", code: "LIB", type: "LIBRARY", floors: ["Reading Hall"] },
    { name: "Computer Laboratory", code: "CS-LAB", type: "LAB", floors: ["Floor 1"] },
    { name: "Cafeteria", code: "CAFE", type: "DINING", floors: ["Ground Floor"] },
  ];

  const buildingMap = new Map<string, string>();
  const roomRefs: Array<{ buildingCode: string; buildingId: string; floorId: string; roomId: string; label: string }> = [];

  for (const b of buildingDefs) {
    const building = await prisma.building.upsert({
      where: { organizationId_code: { organizationId: demoOrg.id, code: b.code } },
      update: { name: b.name },
      create: { organizationId: demoOrg.id, name: b.name, code: b.code, buildingType: b.type },
    });
    buildingMap.set(b.code, building.id);

    for (let i = 0; i < b.floors.length; i++) {
      const floor = await prisma.floor.upsert({
        where: { buildingId_floorNumber: { buildingId: building.id, floorNumber: i } },
        update: { label: b.floors[i]! },
        create: { buildingId: building.id, label: b.floors[i]!, floorNumber: i },
      });

      const roomCode = `${b.code}-R${i + 1}01`;
      const roomName = b.code === "HST-A" && i === 1 ? "Washroom 2" : b.code === "CS-LAB" ? "Computer Lab 3" : `Room ${i + 1}01`;
      const room = await prisma.room.upsert({
        where: { floorId_code: { floorId: floor.id, code: roomCode } },
        update: { name: roomName },
        create: { floorId: floor.id, code: roomCode, name: roomName, roomType: b.type },
      });

      roomRefs.push({
        buildingCode: b.code,
        buildingId: building.id,
        floorId: floor.id,
        roomId: room.id,
        label: `${b.name} – ${b.floors[i]} – ${roomName}`,
      });
    }
  }

  // Create predictable demo QR tokens for top locations
  const qrSamples = [
    { token: "demo-hostel-a-f2-washroom", refIdx: roomRefs.findIndex((r) => r.buildingCode === "HST-A" && r.label.includes("Washroom 2")) },
    { token: "demo-block-a-room-101", refIdx: roomRefs.findIndex((r) => r.buildingCode === "BLK-A") },
    { token: "demo-computer-lab-3", refIdx: roomRefs.findIndex((r) => r.buildingCode === "CS-LAB") },
  ];
  for (const q of qrSamples) {
    const ref = roomRefs[q.refIdx];
    if (!ref) continue;
    await prisma.qrLocationToken.upsert({
      where: { publicToken: q.token },
      update: {},
      create: {
        organizationId: demoOrg.id,
        buildingId: ref.buildingId,
        floorId: ref.floorId,
        roomId: ref.roomId,
        publicToken: q.token,
        tokenHash: hashToken(q.token),
        label: ref.label,
      },
    });
  }

  // 8. Assets & Preventive Maintenance Schedules
  const assetDefs = [
    { code: "AC-BLKA-01", name: "Daikin Split AC 2T", category: "HVAC", bCode: "BLK-A" },
    { code: "WC-MAIN-01", name: "Drinking Water Cooler 150L", category: "PLUMBING", bCode: "MAIN" },
    { code: "LIFT-BLKB-01", name: "Passenger Elevator B1", category: "ELEVATOR", bCode: "BLK-B" },
    { code: "PROJ-LIB-01", name: "Epson Ceiling Projector", category: "IT", bCode: "LIB" },
    { code: "PUMP-HSTA-01", name: "Overhead Tank Pump 5HP", category: "PLUMBING", bCode: "HST-A" },
  ];
  for (const a of assetDefs) {
    const bId = buildingMap.get(a.bCode);
    const asset = await prisma.asset.upsert({
      where: { organizationId_assetCode: { organizationId: demoOrg.id, assetCode: a.code } },
      update: {},
      create: {
        organizationId: demoOrg.id,
        buildingId: bId,
        assetCode: a.code,
        name: a.name,
        category: a.category,
        status: "OPERATIONAL",
        installedAt: new Date("2024-06-15T00:00:00Z"),
        warrantyExpiresAt: new Date("2027-06-15T00:00:00Z"),
      },
    });
    if (a.code === "AC-BLKA-01") {
      const existingSched = await prisma.assetMaintenanceSchedule.count({ where: { assetId: asset.id } });
      if (existingSched === 0) {
        await prisma.assetMaintenanceSchedule.create({
          data: {
            assetId: asset.id,
            departmentId: deptMap.get("HVAC"),
            categoryId: catMap.get("hvac-ac"),
            title: "Quarterly AC Filter & Gas Pressure Inspection",
            intervalDays: 90,
            nextDueAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          },
        });
      }
    }
  }

  // 9. Realistic Sample Tickets
  const student1 = userMap.get("student@campusfix.demo")!;
  const student2 = userMap.get("student2@campusfix.demo")!;
  const tech1 = userMap.get("tech@campusfix.demo")!;
  const tech2 = userMap.get("tech.elec@campusfix.demo")!;
  const manager = userMap.get("manager@campusfix.demo")!;

  const sampleTickets: Array<{
    num: string;
    title: string;
    description: string;
    cat: string;
    dept: string;
    bCode: string;
    priority: TicketPriority;
    status: TicketStatus;
    reporter: string;
    tech?: string;
    channel: string;
    hoursAgo: number;
  }> = [
    {
      num: "CF-DEMO-1001",
      title: "Water leakage in Hostel A Floor 2 Washroom",
      description: "Hostel ke second floor par bathroom ka pipe leak ho raha hai since morning.",
      cat: "plumbing-water",
      dept: "PLUMB",
      bCode: "HST-A",
      priority: "HIGH",
      status: "IN_PROGRESS",
      reporter: student1,
      tech: tech1,
      channel: "VOICE",
      hoursAgo: 5,
    },
    {
      num: "CF-DEMO-1002",
      title: "Continuous dripping tap near Hostel A Washroom 2",
      description: "Water leaking continuously from the washbasin pipeline on 2nd floor Hostel A.",
      cat: "plumbing-water",
      dept: "PLUMB",
      bCode: "HST-A",
      priority: "HIGH",
      status: "OPEN",
      reporter: student2,
      channel: "QR",
      hoursAgo: 3,
    },
    {
      num: "CF-DEMO-1003",
      title: "Broken electrical switchboard in Block A Room 101",
      description: "Two ceiling fan switches are sparking mildly when turned on. Immediate check needed.",
      cat: "electrical",
      dept: "ELEC",
      bCode: "BLK-A",
      priority: "CRITICAL",
      status: "ASSIGNED",
      reporter: student1,
      tech: tech2,
      channel: "WEB",
      hoursAgo: 2,
    },
    {
      num: "CF-DEMO-1004",
      title: "Wi-Fi drops frequently in Computer Lab 3",
      description: "Access point disconnects every 10 minutes during practical examinations.",
      cat: "network-it",
      dept: "IT",
      bCode: "CS-LAB",
      priority: "MEDIUM",
      status: "OPEN",
      reporter: student2,
      channel: "QR",
      hoursAgo: 18,
    },
    {
      num: "CF-DEMO-1005",
      title: "Library AC not cooling properly",
      description: "Main reading hall air conditioner runs fan only; temperature stays above 29C.",
      cat: "hvac-ac",
      dept: "HVAC",
      bCode: "LIB",
      priority: "MEDIUM",
      status: "RESOLUTION_PENDING",
      reporter: student1,
      tech: tech2,
      channel: "WEB",
      hoursAgo: 26,
    },
    {
      num: "CF-DEMO-1006",
      title: "Cafeteria drinking water cooler filter replacement",
      description: "Water flow slowed significantly and taste changed slightly.",
      cat: "plumbing-water",
      dept: "PLUMB",
      bCode: "CAFE",
      priority: "HIGH",
      status: "CLOSED",
      reporter: student1,
      tech: tech1,
      channel: "WEB",
      hoursAgo: 72,
    },
  ];

  const createdIds: string[] = [];
  for (const t of sampleTickets) {
    const existing = await prisma.ticket.findUnique({ where: { ticketNumber: t.num } });
    if (existing) {
      createdIds.push(existing.id);
      continue;
    }
    const createdAt = new Date(Date.now() - t.hoursAgo * 60 * 60 * 1000);
    const ackDue = new Date(createdAt.getTime() + (t.priority === "CRITICAL" ? 15 : 60) * 60 * 1000);
    const resDue = new Date(createdAt.getTime() + (t.priority === "CRITICAL" ? 240 : 720) * 60 * 1000);

    const ticket = await prisma.ticket.create({
      data: {
        ticketNumber: t.num,
        organizationId: demoOrg.id,
        reporterId: t.reporter,
        categoryId: catMap.get(t.cat)!,
        departmentId: deptMap.get(t.dept),
        buildingId: buildingMap.get(t.bCode),
        title: t.title,
        description: t.description,
        aiSummary: t.title,
        sourceChannel: t.channel,
        priority: t.priority,
        status: t.status,
        resolutionSummary:
          t.status === "RESOLUTION_PENDING" || t.status === "CLOSED"
            ? "Inspected unit, replaced faulty seal/filter, tested under load."
            : null,
        acknowledgementDue: ackDue,
        resolutionDueAt: resDue,
        resolvedAt: t.status === "CLOSED" ? new Date(createdAt.getTime() + 18 * 60 * 60 * 1000) : null,
        closedAt: t.status === "CLOSED" ? new Date(createdAt.getTime() + 20 * 60 * 60 * 1000) : null,
        createdAt,
        updatedAt: createdAt,
      },
    });
    createdIds.push(ticket.id);

    await prisma.ticketStatusHistory.create({
      data: {
        ticketId: ticket.id,
        fromStatus: null,
        toStatus: t.status,
        changedById: t.reporter,
        reason: "Seeded demo record",
        createdAt,
      },
    });

    if (t.tech) {
      await prisma.ticketAssignment.create({
        data: {
          ticketId: ticket.id,
          technicianId: t.tech,
          assignedById: manager,
          acceptedAt: t.status !== "ASSIGNED" ? new Date(createdAt.getTime() + 20 * 60 * 1000) : null,
        },
      });
    }

    if (t.status === "CLOSED") {
      await prisma.feedback.create({
        data: {
          ticketId: ticket.id,
          userId: t.reporter,
          closureCycle: 1,
          rating: 5,
          comments: "Resolved promptly and water tastes fresh again.",
          issueFixed: true,
          wouldReportAgain: true,
        },
      });
    }
  }

  // Group duplicate water leakage tickets in Hostel A
  const existingGroup = await prisma.ticketIncidentGroup.findFirst({
    where: { organizationId: demoOrg.id, title: "Hostel A Floor 2 Water Leakage Incident" },
  });
  if (!existingGroup && createdIds[0] && createdIds[1]) {
    const grp = await prisma.ticketIncidentGroup.create({
      data: {
        organizationId: demoOrg.id,
        title: "Hostel A Floor 2 Water Leakage Incident",
        summary: "Grouped related pipe and washbasin leakage reports from Hostel A Floor 2.",
      },
    });
    await prisma.incidentGroupMember.createMany({
      data: [
        { groupId: grp.id, ticketId: createdIds[0] },
        { groupId: grp.id, ticketId: createdIds[1] },
      ],
      skipDuplicates: true,
    });
  }

  console.log("CampusFix seed complete.");
  console.log("Demo accounts");
  for (const u of userDefs) {
    console.log(`  - ${u.role}: ${u.email}`);
  }
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
