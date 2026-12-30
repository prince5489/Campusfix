import { busyStatuses, tryDispatch } from "../tickets/dispatch.js";
import crypto from "crypto";
import { Router } from "express";
import QRCode from "qrcode";
import {
  CATEGORY_RULES,
  createBuildingSchema,
  createDepartmentSchema,
  createFloorSchema,
  createRoomSchema,
} from "@campusfix/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { AppError, sendSuccess } from "../../config/errors.js";
import { requireAuth, requireOrgContext, requireRoles } from "../../middleware/auth.js";

export const locationsRouter = Router();

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

// Public QR resolution — returns ONLY non-sensitive location/org labels + categories
locationsRouter.get("/qr/:token", async (req, res, next) => {
  try {
    const token = String(req.params.token ?? "").trim();
    const record = await prisma.qrLocationToken.findUnique({
      where: { publicToken: token },
      include: {
        organization: { select: { id: true, name: true, slug: true, status: true } },
        building: { select: { id: true, name: true, code: true } },
        floor: { select: { id: true, label: true, floorNumber: true } },
        room: { select: { id: true, name: true, code: true, roomType: true } },
        asset: { select: { id: true, name: true, assetCode: true, category: true } },
      },
    });

    if (!record || !record.isActive || record.organization.status !== "ACTIVE") {
      throw new AppError("QR_NOT_FOUND", "QR code is invalid or inactive.", 404);
    }

    const categories = await prisma.ticketCategory.findMany({
      where: { organizationId: record.organizationId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    });

    return sendSuccess(res, "QR location resolved.", {
      token: record.publicToken,
      label: record.label,
      organization: { id: record.organization.id, name: record.organization.name },
      building: record.building,
      floor: record.floor,
      room: record.room,
      asset: record.asset,
      categories,
    });
  } catch (err) {
    return next(err);
  }
});

locationsRouter.post("/qr/:token/resolve-location", async (req, res, next) => {
  try {
    const token = String(req.params.token ?? "").trim();
    const record = await prisma.qrLocationToken.findUnique({
      where: { publicToken: token },
      select: {
        organizationId: true,
        buildingId: true,
        floorId: true,
        roomId: true,
        assetId: true,
        label: true,
        isActive: true,
      },
    });
    if (!record || !record.isActive) {
      throw new AppError("QR_NOT_FOUND", "QR code is invalid or inactive.", 404);
    }
    return sendSuccess(res, "Location IDs resolved.", record);
  } catch (err) {
    return next(err);
  }
});

locationsRouter.get(
  "/technicians/availability",
  requireAuth,
  requireOrgContext,
  requireRoles("TECHNICIAN"),
  async (req, res, next) => {
    try {
      const organizationId = req.auth!.organizationId!;
      const userId = req.auth!.userId;
      const membership = await prisma.organizationMembership.findUniqueOrThrow({
        where: { organizationId_userId: { organizationId, userId } },
        select: { availableUntil: true, specialty: { select: { name: true } } },
      });
      const active = await prisma.ticketAssignment.count({
        where: { technicianId: userId, isActive: true, ticket: { status: { in: busyStatuses } } },
      });
      return sendSuccess(res, "Availability loaded.", { ...membership, active });
    } catch (error) {
      next(error);
    }
  },
);
locationsRouter.patch(
  "/technicians/availability",
  requireAuth,
  requireOrgContext,
  requireRoles("TECHNICIAN"),
  async (req, res, next) => {
    try {
      const organizationId = req.auth!.organizationId!;
      const userId = req.auth!.userId;
      const available = req.body?.available;
      if (typeof available !== "boolean")
        throw new AppError("INVALID_STATUS", "Select your availability.");
      const availableUntil = available ? new Date(Date.now() + 8 * 3600000) : null;
      const changed = await prisma.organizationMembership.updateMany({
        where: {
          organizationId,
          userId,
          isActive: true,
          role: { key: "TECHNICIAN" },
          ...(available ? { specialtyId: { not: null } } : {}),
        },
        data: { availableUntil },
      });
      if (!changed.count)
        throw new AppError("NO_SPECIALTY", "Ask your manager to select your specialty first.", 409);
      if (available) await tryDispatch(organizationId, userId);
      return sendSuccess(res, "Availability saved.", { availableUntil });
    } catch (error) {
      next(error);
    }
  },
);
locationsRouter.patch(
  "/technicians/:userId/specialty",
  requireAuth,
  requireOrgContext,
  requireRoles("ORG_ADMIN", "FACILITY_MANAGER", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const organizationId = req.auth!.organizationId!;
      const tech = await prisma.organizationMembership.findFirst({
        where: {
          organizationId,
          userId: String(req.params.userId),
          isActive: true,
          role: { key: "TECHNICIAN" },
        },
      });
      if (!tech) throw new AppError("NOT_FOUND", "Technician not found at this place.", 404);
      const categoryId = req.body?.categoryId;
      if (categoryId !== null && (typeof categoryId !== "string" || !categoryId))
        throw new AppError("INVALID_CATEGORY", "Select a specialty.");
      const result = await prisma.$transaction(async (tx) => {
        let departmentId: string | null = null;
        if (categoryId) {
          const category = await tx.ticketCategory.findFirst({
            where: { organizationId, id: categoryId },
          });
          if (!category) throw new AppError("NOT_FOUND", "Select a category at this place.", 404);
          departmentId = category.departmentId;
          if (!departmentId) {
            const code =
              CATEGORY_RULES.find((rule) => rule.slug === category.slug)?.departmentCode ?? "GEN";
            const department = await tx.department.upsert({
              where: { organizationId_code: { organizationId, code } },
              create: { organizationId, code, name: category.name },
              update: {},
            });
            departmentId = department.id;
            await tx.ticketCategory.update({ where: { id: category.id }, data: { departmentId } });
            await tx.ticket.updateMany({
              where: {
                organizationId,
                categoryId,
                departmentId: null,
                status: { in: ["OPEN", "REOPENED"] },
              },
              data: { departmentId },
            });
          }
        }
        return tx.organizationMembership.update({
          where: { id: tech.id },
          data: { departmentId, specialtyId: categoryId, availableUntil: null },
          select: { departmentId: true },
        });
      });
      return sendSuccess(res, "Specialty updated.", result);
    } catch (error) {
      return next(error);
    }
  },
);

// Tenant-scoped metadata (authenticated)
locationsRouter.get("/locations/meta", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId!;
    const [buildings, departments, categories, technicians, assets] = await Promise.all([
      prisma.building.findMany({
        where: { organizationId: orgId },
        orderBy: { name: "asc" },
        include: {
          floors: {
            orderBy: { floorNumber: "asc" },
            include: { rooms: { orderBy: { code: "asc" } } },
          },
        },
      }),
      prisma.department.findMany({ where: { organizationId: orgId }, orderBy: { name: "asc" } }),
      prisma.ticketCategory.findMany({
        where: { organizationId: orgId },
        orderBy: { name: "asc" },
        include: { department: { select: { id: true, name: true, code: true } } },
      }),
      prisma.organizationMembership.findMany({
        where: {
          organizationId: orgId,
          isActive: true,
          user: { status: "ACTIVE" },
          role: { key: "TECHNICIAN" },
        },
        include: {
          user: { select: { id: true, fullName: true, email: true } },
          department: { select: { id: true, name: true, code: true } },
        },
      }),
      prisma.asset.findMany({
        where: { organizationId: orgId },
        orderBy: { assetCode: "asc" },
        select: {
          id: true,
          assetCode: true,
          name: true,
          category: true,
          buildingId: true,
          roomId: true,
          status: true,
        },
      }),
    ]);

    return sendSuccess(res, "Location metadata loaded.", {
      buildings,
      departments,
      categories,
      technicians:
        req.auth!.role === "STUDENT"
          ? []
          : technicians.map((t) => ({
              id: t.user.id,
              fullName: t.user.fullName,
              email: t.user.email,
              department: t.department,
              specialtyId: t.specialtyId,
              availableUntil: t.availableUntil,
            })),
      assets,
    });
  } catch (err) {
    return next(err);
  }
});

locationsRouter.post(
  "/departments",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createDepartmentSchema.parse(req.body);
      const dept = await prisma.department.create({
        data: { organizationId: req.auth!.organizationId!, ...parsed },
      });
      return sendSuccess(res, "Department created.", dept, 201);
    } catch (err) {
      return next(err);
    }
  },
);

locationsRouter.post(
  "/buildings",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createBuildingSchema.parse(req.body);
      const building = await prisma.building.create({
        data: { organizationId: req.auth!.organizationId!, ...parsed },
      });
      return sendSuccess(res, "Building created.", building, 201);
    } catch (err) {
      return next(err);
    }
  },
);

locationsRouter.post(
  "/floors",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createFloorSchema.parse(req.body);
      const building = await prisma.building.findFirst({
        where: { id: parsed.buildingId, organizationId: req.auth!.organizationId! },
      });
      if (!building) throw new AppError("NOT_FOUND", "Building not found in your organization.", 404);
      const floor = await prisma.floor.create({ data: parsed });
      return sendSuccess(res, "Floor created.", floor, 201);
    } catch (err) {
      return next(err);
    }
  },
);

locationsRouter.post(
  "/rooms",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createRoomSchema.parse(req.body);
      const floor = await prisma.floor.findFirst({
        where: { id: parsed.floorId, building: { organizationId: req.auth!.organizationId! } },
      });
      if (!floor) throw new AppError("NOT_FOUND", "Floor not found in your organization.", 404);
      const room = await prisma.room.create({ data: parsed });
      return sendSuccess(res, "Room created.", room, 201);
    } catch (err) {
      return next(err);
    }
  },
);

locationsRouter.post(
  "/locations/:id/qr",
  requireAuth,
  requireOrgContext,
  requireRoles("ORG_ADMIN", "FACILITY_MANAGER", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const orgId = req.auth!.organizationId!;
      const roomId = String(req.params.id);
      const room = await prisma.room.findFirst({
        where: { id: roomId, floor: { building: { organizationId: orgId } } },
        include: { floor: { include: { building: true } } },
      });
      if (!room) throw new AppError("NOT_FOUND", "Room not found in your organization.", 404);

      const publicToken = `cf_${crypto.randomBytes(10).toString("hex")}`;
      const label = `${room.floor.building.name} – ${room.floor.label} – ${room.name}`;
      const record = await prisma.qrLocationToken.create({
        data: {
          organizationId: orgId,
          buildingId: room.floor.buildingId,
          floorId: room.floorId,
          roomId: room.id,
          publicToken,
          tokenHash: hashToken(publicToken),
          label,
        },
      });

      const url = `${env.WEB_URL}/qr/${publicToken}`;
      const qrDataUrl = await QRCode.toDataURL(url, { width: 320, margin: 2 });
      return sendSuccess(res, "QR code generated.", { ...record, url, qrDataUrl }, 201);
    } catch (err) {
      return next(err);
    }
  },
);

locationsRouter.get(
  "/locations/qr/batch",
  requireAuth,
  requireOrgContext,
  requireRoles("ORG_ADMIN", "FACILITY_MANAGER", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const tokens = await prisma.qrLocationToken.findMany({
        where: { organizationId: req.auth!.organizationId!, isActive: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      });

      const items = await Promise.all(
        tokens.map(async (t) => {
          const url = `${env.WEB_URL}/qr/${t.publicToken}`;
          const qrDataUrl = await QRCode.toDataURL(url, { width: 220, margin: 1 });
          return {
            id: t.id,
            label: t.label,
            publicToken: t.publicToken,
            url,
            qrDataUrl,
            createdAt: t.createdAt,
          };
        }),
      );

      return sendSuccess(res, "Printable QR batch generated.", { items });
    } catch (err) {
      return next(err);
    }
  },
);
