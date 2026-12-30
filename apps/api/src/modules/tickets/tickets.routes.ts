import { tryDispatch } from "./dispatch.js";
import { cancelTicketJobs } from "../../workers/sla.worker.js";
import { deleteStoredFile } from "../uploads/storage.service.js";
import { logger } from "../../config/logger.js";
import crypto from "crypto";
import { Router } from "express";
import type { Prisma } from "@prisma/client";
import {
  assignTicketSchema,
  createCommentSchema,
  createTicketSchema,
  reasonActionSchema,
  submitFeedbackSchema,
  submitResolutionSchema,
  ticketFilterSchema,
  validateTicketTransition,
  verifyResolutionSchema,
} from "@campusfix/shared";
import { prisma } from "../../config/prisma.js";
import { AppError, sendSuccess } from "../../config/errors.js";
import { requireAuth, requireOrgContext, requireRoles } from "../../middleware/auth.js";
import { calculateSlaDeadlines } from "../sla/sla-calculator.js";
import { notifyUsers } from "../notifications/notification.service.js";
import { writeAuditLog } from "../audit/audit.service.js";
import { scheduleSlaCheckJob } from "../../workers/sla.worker.js";

export const ticketsRouter = Router();

function generateTicketNumber(): string {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(5).toString("hex").toUpperCase();
  return `CF-${datePart}-${rand}`;
}

async function loadAuthorizedTicket(
  ticketId: string,
  auth: NonNullable<Express.Request["auth"]>,
  options?: { allowTechnicianUnassigned?: boolean },
) {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      department: { select: { id: true, name: true, code: true } },
      building: { select: { id: true, name: true, code: true } },
      floor: { select: { id: true, label: true, floorNumber: true } },
      room: { select: { id: true, name: true, code: true } },
      asset: { select: { id: true, assetCode: true, name: true } },
      reporter: { select: { id: true, fullName: true, email: true } },
      assignments: {
        orderBy: { assignedAt: "desc" },
        include: { technician: { select: { id: true, fullName: true, email: true } } },
      },
      attachments: { orderBy: { createdAt: "asc" } },
      statusHistory: {
        orderBy: { createdAt: "asc" },
        include: { changedBy: { select: { id: true, fullName: true } } },
      },
      comments: {
        orderBy: { createdAt: "asc" },
        include: { author: { select: { id: true, fullName: true } } },
      },
      escalations: { orderBy: { createdAt: "desc" } },
      feedbacks: { orderBy: { createdAt: "desc" } },
      incidentMembers: {
        include: { group: { select: { id: true, title: true, status: true } } },
      },
    },
  });

  if (!ticket) throw new AppError("TICKET_NOT_FOUND", "Ticket not found.", 404);

  if (!auth.isPlatformAdmin && ticket.organizationId !== auth.organizationId) {
    throw new AppError("FORBIDDEN", "Not authorized to access this ticket.", 403);
  }

  if (auth.role === "STUDENT" && ticket.reporterId !== auth.userId) {
    throw new AppError("FORBIDDEN", "Students can only view their own tickets.", 403);
  }

  if (auth.role === "TECHNICIAN" && !options?.allowTechnicianUnassigned) {
    const isAssigned = ticket.assignments.some((a) => a.isActive && a.technicianId === auth.userId);
    if (!isAssigned) {
      throw new AppError("FORBIDDEN", "Technicians can only access assigned tickets.", 403);
    }
  }

  // Queue processing may be triggered by a different resident's report.
  for(const entry of ticket.statusHistory){
    const metadata=entry.metadata;
    if(metadata && typeof metadata==="object" && !Array.isArray(metadata) && metadata.automatic===true){
      entry.changedById="system";
      entry.changedBy={id:"system",fullName:"CampusFix"};
    }
  }
  // Strip internal staff notes for students
  if (auth.role === "STUDENT") {
    return {
      ...ticket,
      comments: ticket.comments.filter((c) => !c.isInternal),
    };
  }
  return ticket;
}

async function getManagerIds(organizationId: string): Promise<string[]> {
  const rows = await prisma.organizationMembership.findMany({
    where: {
      organizationId,
      isActive: true,
      role: { key: { in: ["FACILITY_MANAGER", "ORG_ADMIN"] } },
    },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

ticketsRouter.post("/", requireAuth, async (req, res, next) => {
  try {
    const parsed = createTicketSchema.parse(req.body);

    // Resolve organization from QR token (if provided) OR authenticated membership
    let orgId = req.auth!.organizationId;
    let buildingId = parsed.buildingId ?? null;
    let floorId = parsed.floorId ?? null;
    let roomId = parsed.roomId ?? null;
    let assetId = parsed.assetId ?? null;

    if (parsed.qrToken) {
      const qr = await prisma.qrLocationToken.findUnique({
        where: { publicToken: parsed.qrToken },
      });
      if (!qr || !qr.isActive) {
        throw new AppError("INVALID_QR", "Invalid or inactive QR code.", 400);
      }
      if (qr.organizationId !== orgId && !req.auth!.isPlatformAdmin) {
        throw new AppError("TENANT_MISMATCH", "QR code belongs to another organization.", 403);
      }
      orgId = qr.organizationId;
      buildingId = qr.buildingId;
      floorId = qr.floorId;
      roomId = qr.roomId;
      assetId = qr.assetId;
    }

    if (!orgId) {
      throw new AppError("NO_ORGANIZATION", "Join an organization before creating a ticket.", 403);
    }

    if (!parsed.qrToken) {
      const invalid = () =>
        new AppError("INVALID_LOCATION", "Choose a location at your current place.", 400);
      if (roomId) {
        const room = await prisma.room.findFirst({
          where: { id: roomId, floor: { building: { organizationId: orgId } } },
          include: { floor: true },
        });
        if (!room || (floorId && floorId !== room.floorId)) throw invalid();
        floorId = room.floorId;
      }
      if (floorId) {
        const floor = await prisma.floor.findFirst({
          where: { id: floorId, building: { organizationId: orgId } },
        });
        if (!floor || (buildingId && buildingId !== floor.buildingId)) throw invalid();
        buildingId = floor.buildingId;
      }
      if (
        buildingId &&
        !(await prisma.building.findFirst({ where: { id: buildingId, organizationId: orgId } }))
      )
        throw invalid();
      if (assetId && !(await prisma.asset.findFirst({ where: { id: assetId, organizationId: orgId } })))
        throw invalid();
    }
    // Idempotency protection for offline PWA sync & double submits
    if (parsed.idempotencyKey) {
      const existing = await prisma.ticket.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: orgId,
            idempotencyKey: parsed.idempotencyKey,
          },
        },
      });
      if (existing) {
        if (existing.reporterId !== req.auth!.userId)
          throw new AppError("DUPLICATE_KEY", "Please resubmit your report.", 409);
        return sendSuccess(res, "Duplicate submission returned existing ticket.", existing, 200);
      }
    }

    const category = await prisma.ticketCategory.findFirst({
      where: {
        organizationId: orgId,
        OR: [{ id: parsed.categoryId }, { slug: parsed.categoryId }],
      },
    });
    if (!category) {
      throw new AppError("CATEGORY_NOT_FOUND", "Selected category not found in this organization.", 400);
    }

    // Lookup SLA policy (category-specific first, then org-level default)
    const policy =
      (await prisma.slaPolicy.findFirst({
        where: { organizationId: orgId, priority: parsed.priority, categoryId: category.id },
      })) ??
      (await prisma.slaPolicy.findFirst({
        where: { organizationId: orgId, priority: parsed.priority, categoryId: null },
      }));

    const now = new Date();
    const deadlines = calculateSlaDeadlines(now, parsed.priority, policy);

    const ticket = await prisma.$transaction(async (tx) => {
      const created = await tx.ticket.create({
        data: {
          ticketNumber: generateTicketNumber(),
          organizationId: orgId!,
          reporterId: req.auth!.userId,
          categoryId: category.id,
          departmentId: category.departmentId,
          buildingId,
          floorId,
          roomId,
          assetId,
          locationNote: parsed.locationNote,
          title: parsed.title,
          description: parsed.description,
          aiSummary: parsed.title,
          sourceChannel: parsed.sourceChannel,
          languageHint: parsed.languageHint,
          priority: parsed.priority,
          status: "OPEN",
          idempotencyKey: parsed.idempotencyKey,
          acknowledgementDue: deadlines.acknowledgementDue,
          resolutionDueAt: deadlines.resolutionDueAt,
        },
      });

      await tx.ticketStatusHistory.create({
        data: {
          ticketId: created.id,
          fromStatus: null,
          toStatus: "OPEN",
          changedById: req.auth!.userId,
          reason: `Created via ${parsed.sourceChannel}`,
        },
      });

      await tx.slaJob.create({
        data: {
          ticketId: created.id,
          jobType: "RES_BREACH",
          idempotencyKey: `sla:${created.id}:RES_BREACH`,
          scheduledFor: deadlines.resolutionDueAt,
        },
      });

      return created;
    });

    await scheduleSlaCheckJob({
      ticketId: ticket.id,
      scheduledFor: deadlines.resolutionDueAt,
      idempotencyKey: `sla:${ticket.id}:RES_BREACH`,
    });

    const managerIds = await getManagerIds(orgId);
    await notifyUsers({
      userIds: managerIds,
      organizationId: orgId,
      ticketId: ticket.id,
      eventType: "TICKET_CREATED",
      title: `New ${ticket.priority} Ticket: ${ticket.ticketNumber}`,
      body: ticket.title,
      sendEmail: ticket.priority === "CRITICAL",
    });

    await writeAuditLog({
      organizationId: orgId,
      actorId: req.auth!.userId,
      action: "TICKET_CREATED",
      entityType: "Ticket",
      entityId: ticket.id,
      details: { ticketNumber: ticket.ticketNumber, priority: ticket.priority },
      ipAddress: req.ip,
    });

    const matches = await tryDispatch(orgId, req.auth!.userId);
    const assigned = matches.some((m) => m.ticket.id === ticket.id);
    return sendSuccess(
      res,
      "Complaint submitted successfully.",
      assigned ? { ...ticket, status: "ASSIGNED" } : ticket,
      201,
    );
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.get("/", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const filter = ticketFilterSchema.parse(req.query);
    const auth = req.auth!;
    const where: Prisma.TicketWhereInput = {};

    if (!auth.isPlatformAdmin) {
      where.organizationId = auth.organizationId!;
    }
    if (auth.role === "STUDENT") {
      where.reporterId = auth.userId;
    } else if (auth.role === "TECHNICIAN") {
      where.assignments = { some: { technicianId: auth.userId, isActive: true } };
    }

    if (filter.status) where.status = filter.status;
    if (filter.priority) where.priority = filter.priority;
    if (filter.categoryId) where.categoryId = filter.categoryId;
    if (filter.buildingId) where.buildingId = filter.buildingId;
    if (filter.departmentId) where.departmentId = filter.departmentId;
    if (filter.overdueOnly) {
      where.resolutionDueAt = { lt: new Date() };
      where.status = { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] };
    }
    if (filter.search) {
      where.OR = [
        { ticketNumber: { contains: filter.search, mode: "insensitive" } },
        { title: { contains: filter.search, mode: "insensitive" } },
        { description: { contains: filter.search, mode: "insensitive" } },
      ];
    }

    const [total, items, counts] = await Promise.all([
      prisma.ticket.count({ where }),
      prisma.ticket.findMany({
        where,
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
        orderBy: { [filter.sortBy]: filter.sortOrder },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          department: { select: { id: true, name: true, code: true } },
          building: { select: { id: true, name: true, code: true } },
          room: { select: { id: true, name: true, code: true } },
          reporter: { select: { id: true, fullName: true } },
          assignments: {
            where: { isActive: true },
            include: { technician: { select: { id: true, fullName: true } } },
          },
          _count: { select: { comments: true, attachments: true } },
        },
      }),
      ["STUDENT", "TECHNICIAN"].includes(auth.role)
        ? prisma.ticket.groupBy({ by: ["status"], where, _count: { id: true } })
        : [],
    ]);

    return sendSuccess(res, "Tickets fetched.", {
      statusCounts: Object.fromEntries(counts.map((group) => [group.status, group._count.id])),
      items,
      page: filter.page,
      pageSize: filter.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filter.pageSize)),
    });
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.get("/:id", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);
    return sendSuccess(res, "Ticket details loaded.", ticket);
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post(
  "/:id/assign",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = assignTicketSchema.parse(req.body);
      const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);

      const check = validateTicketTransition(ticket.status, "ASSIGNED", req.auth!.role);
      if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

      if (
        parsed.departmentId &&
        !(await prisma.department.findFirst({
          where: { id: parsed.departmentId, organizationId: ticket.organizationId },
        }))
      )
        throw new AppError("INVALID_DEPARTMENT", "Choose a department at this place.", 400);
      const techMember = await prisma.organizationMembership.findFirst({
        where: {
          organizationId: ticket.organizationId,
          userId: parsed.technicianId,
          isActive: true,
          user: { status: "ACTIVE" },
          role: { key: "TECHNICIAN" },
        },
        include: { user: { select: { id: true, fullName: true } } },
      });
      if (!techMember) {
        throw new AppError("TECHNICIAN_NOT_FOUND", "Technician not found in this organization.", 404);
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.ticketAssignment.updateMany({
          where: { ticketId: ticket.id, isActive: true },
          data: { isActive: false },
        });
        await tx.ticketAssignment.create({
          data: {
            ticketId: ticket.id,
            technicianId: techMember.userId,
            assignedById: req.auth!.userId,
            isActive: true,
          },
        });
        const t = await tx.ticket.update({
          where: { id: ticket.id, updatedAt: ticket.updatedAt },
          data: {
            status: "ASSIGNED",
            departmentId: parsed.departmentId ?? ticket.departmentId,
            priority: parsed.priority ?? ticket.priority,
          },
        });
        await tx.ticketStatusHistory.create({
          data: {
            ticketId: ticket.id,
            fromStatus: ticket.status,
            toStatus: "ASSIGNED",
            changedById: req.auth!.userId,
            reason: parsed.note ?? `Assigned to ${techMember.user.fullName}`,
          },
        });
        return t;
      });

      await notifyUsers({
        userIds: [techMember.userId, ticket.reporterId],
        organizationId: ticket.organizationId,
        ticketId: ticket.id,
        eventType: "TICKET_ASSIGNED",
        title: `Ticket ${ticket.ticketNumber} Assigned`,
        body: `${ticket.title} assigned to ${techMember.user.fullName}.`,
        sendEmail: true,
      });

      await writeAuditLog({
        organizationId: ticket.organizationId,
        actorId: req.auth!.userId,
        action: "TICKET_ASSIGNED",
        entityType: "Ticket",
        entityId: ticket.id,
        details: { technicianId: techMember.userId },
      });

      await tryDispatch(ticket.organizationId, req.auth!.userId);
      return sendSuccess(res, "Technician assigned.", updated);
    } catch (err) {
      return next(err);
    }
  },
);

ticketsRouter.post("/:id/accept", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);
    const check = validateTicketTransition(ticket.status, "ACKNOWLEDGED", req.auth!.role);
    if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.ticketAssignment.updateMany({
        where: { ticketId: ticket.id, technicianId: req.auth!.userId, isActive: true },
        data: { acceptedAt: new Date() },
      });
      const t = await tx.ticket.update({
        where: { id: ticket.id, updatedAt: ticket.updatedAt },
        data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date() },
      });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: ticket.id,
          fromStatus: ticket.status,
          toStatus: "ACKNOWLEDGED",
          changedById: req.auth!.userId,
          reason: "Assignment accepted by technician",
        },
      });
      return t;
    });

    await notifyUsers({
      userIds: [ticket.reporterId],
      organizationId: ticket.organizationId,
      ticketId: ticket.id,
      eventType: "ASSIGNMENT_ACCEPTED",
      title: `${ticket.ticketNumber} Acknowledged`,
      body: `Technician accepted your complaint: ${ticket.title}`,
    });

    return sendSuccess(res, "Assignment accepted.", updated);
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post("/:id/reject-assignment", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const parsed = reasonActionSchema.parse(req.body);
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);
    const check = validateTicketTransition(ticket.status, "OPEN", req.auth!.role, parsed.reason);
    if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.ticketAssignment.updateMany({
        where: { ticketId: ticket.id, isActive: true },
        data: { isActive: false, rejectedAt: new Date(), rejectReason: parsed.reason },
      });
      const t = await tx.ticket.update({
        where: { id: ticket.id, updatedAt: ticket.updatedAt },
        data: { status: "OPEN" },
      });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: ticket.id,
          fromStatus: ticket.status,
          toStatus: "OPEN",
          changedById: req.auth!.userId,
          reason: parsed.reason,
        },
      });
      return t;
    });

    const managers = await getManagerIds(ticket.organizationId);
    await notifyUsers({
      userIds: managers,
      organizationId: ticket.organizationId,
      ticketId: ticket.id,
      eventType: "ASSIGNMENT_REJECTED",
      title: `Assignment Rejected: ${ticket.ticketNumber}`,
      body: parsed.reason,
    });

    const matches = await tryDispatch(ticket.organizationId, req.auth!.userId);
    return sendSuccess(
      res,
      "Assignment declined.",
      matches.some((m) => m.ticket.id === ticket.id) ? { ...updated, status: "ASSIGNED" } : updated,
    );
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post("/:id/start-work", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);
    const check = validateTicketTransition(ticket.status, "IN_PROGRESS", req.auth!.role);
    if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.ticket.update({
        where: { id: ticket.id, updatedAt: ticket.updatedAt },
        data: { status: "IN_PROGRESS" },
      });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: ticket.id,
          fromStatus: ticket.status,
          toStatus: "IN_PROGRESS",
          changedById: req.auth!.userId,
          reason: "Work started",
        },
      });
      return t;
    });

    await notifyUsers({
      userIds: [ticket.reporterId],
      organizationId: ticket.organizationId,
      ticketId: ticket.id,
      eventType: "TICKET_STATUS_CHANGED",
      title: `${ticket.ticketNumber} In Progress`,
      body: `Repair work has started on: ${ticket.title}`,
    });

    return sendSuccess(res, "Ticket moved to IN_PROGRESS.", updated);
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post("/:id/hold", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const parsed = reasonActionSchema.parse(req.body);
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);
    const check = validateTicketTransition(ticket.status, "ON_HOLD", req.auth!.role, parsed.reason);
    if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.ticket.update({
        where: { id: ticket.id, updatedAt: ticket.updatedAt },
        data: { status: "ON_HOLD" },
      });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: ticket.id,
          fromStatus: ticket.status,
          toStatus: "ON_HOLD",
          changedById: req.auth!.userId,
          reason: parsed.reason,
        },
      });
      return t;
    });

    return sendSuccess(res, "Ticket placed on hold.", updated);
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post("/:id/submit-resolution", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const parsed = submitResolutionSchema.parse(req.body);
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);
    const check = validateTicketTransition(ticket.status, "RESOLUTION_PENDING", req.auth!.role);
    if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.ticket.update({
        where: { id: ticket.id, updatedAt: ticket.updatedAt },
        data: {
          status: "RESOLUTION_PENDING",
          resolutionSummary: parsed.resolutionSummary,
          materialsUsed: parsed.materialsUsed,
          resolutionSubmittedAt: new Date(),
        },
      });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: ticket.id,
          fromStatus: ticket.status,
          toStatus: "RESOLUTION_PENDING",
          changedById: req.auth!.userId,
          reason: parsed.resolutionSummary,
        },
      });
      return t;
    });

    const managers = await getManagerIds(ticket.organizationId);
    await notifyUsers({
      userIds: [ticket.reporterId, ...managers],
      organizationId: ticket.organizationId,
      ticketId: ticket.id,
      eventType: "RESOLUTION_SUBMITTED",
      title: `Verify Resolution: ${ticket.ticketNumber}`,
      body: parsed.resolutionSummary,
      sendEmail: true,
    });

    return sendSuccess(res, "Resolution submitted for reporter verification.", updated);
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post("/:id/verify-resolution", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const parsed = verifyResolutionSchema.parse(req.body);
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);

    if (ticket.status !== "RESOLUTION_PENDING")
      throw new AppError("INVALID_TRANSITION", "This repair is no longer waiting for review.", 409);
    if (parsed.approved) {
      const check = validateTicketTransition(ticket.status, "RESOLVED", req.auth!.role);
      if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

      const updated = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const t = await tx.ticket.update({
          where: { id: ticket.id, updatedAt: ticket.updatedAt },
          data: { status: "CLOSED", resolvedAt: now, closedAt: now },
        });
        await tx.ticketStatusHistory.create({
          data: {
            ticketId: ticket.id,
            fromStatus: ticket.status,
            toStatus: "RESOLVED",
            changedById: req.auth!.userId,
            reason: "Resolution verified by reporter/manager",
          },
        });
        await tx.ticketStatusHistory.create({
          data: {
            ticketId: ticket.id,
            fromStatus: "RESOLVED",
            toStatus: "CLOSED",
            changedById: req.auth!.userId,
            reason: "Ticket closed after verified resolution",
          },
        });
        await tx.slaJob.updateMany({
          where: { ticketId: ticket.id, status: "SCHEDULED" },
          data: { status: "CANCELLED" },
        });
        return t;
      });

      const techIds = ticket.assignments.filter((a) => a.isActive).map((a) => a.technicianId);
      await notifyUsers({
        userIds: techIds,
        organizationId: ticket.organizationId,
        ticketId: ticket.id,
        eventType: "TICKET_CLOSED",
        title: `Ticket Closed: ${ticket.ticketNumber}`,
        body: "The reporter confirmed your resolution.",
      });

      await tryDispatch(ticket.organizationId, req.auth!.userId);
      return sendSuccess(res, "Resolution confirmed and ticket closed.", updated);
    }

    // Rejected -> REOPENED
    if (!parsed.reason || parsed.reason.trim().length < 3) {
      throw new AppError("REASON_REQUIRED", "Provide a reason when rejecting a resolution.", 400);
    }
    const check = validateTicketTransition(ticket.status, "REOPENED", req.auth!.role, parsed.reason);
    if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.ticket.update({
        where: { id: ticket.id, updatedAt: ticket.updatedAt },
        data: { status: "REOPENED", reopenCount: { increment: 1 }, resolutionSubmittedAt: null },
      });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: ticket.id,
          fromStatus: ticket.status,
          toStatus: "REOPENED",
          changedById: req.auth!.userId,
          reason: parsed.reason,
        },
      });
      return t;
    });

    const techIds = ticket.assignments.filter((a) => a.isActive).map((a) => a.technicianId);
    const managers = await getManagerIds(ticket.organizationId);
    await notifyUsers({
      userIds: [...techIds, ...managers],
      organizationId: ticket.organizationId,
      ticketId: ticket.id,
      eventType: "RESOLUTION_REJECTED",
      title: `Resolution Rejected: ${ticket.ticketNumber}`,
      body: parsed.reason,
      sendEmail: true,
    });

    return sendSuccess(res, "Resolution rejected. Ticket reopened.", updated);
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post("/:id/reopen", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const parsed = reasonActionSchema.parse(req.body);
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);
    const check = validateTicketTransition(ticket.status, "REOPENED", req.auth!.role, parsed.reason);
    if (!check.valid) throw new AppError("INVALID_TRANSITION", check.message, 409);

    const policy =
      (await prisma.slaPolicy.findFirst({
        where: {
          organizationId: ticket.organizationId,
          priority: ticket.priority,
          categoryId: ticket.categoryId,
        },
      })) ??
      (await prisma.slaPolicy.findFirst({
        where: { organizationId: ticket.organizationId, priority: ticket.priority, categoryId: null },
      }));
    const { resolutionDueAt } = calculateSlaDeadlines(new Date(), ticket.priority, policy);
    const idempotencyKey = "sla:" + ticket.id + ":RES_BREACH:" + (ticket.reopenCount + 1);
    const updated = await prisma.$transaction(async (tx) => {
      await tx.slaJob.updateMany({
        where: { ticketId: ticket.id, status: "SCHEDULED" },
        data: { status: "CANCELLED" },
      });
      await tx.slaJob.create({
        data: {
          ticketId: ticket.id,
          jobType: "RES_BREACH",
          idempotencyKey,
          scheduledFor: resolutionDueAt,
        },
      });
      const t = await tx.ticket.update({
        where: { id: ticket.id, status: ticket.status },
        data: {
          status: "REOPENED",
          reopenCount: { increment: 1 },
          closedAt: null,
          resolvedAt: null,
          resolutionSubmittedAt: null,
          isEscalated: false,
          resolutionDueAt,
        },
      });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: ticket.id,
          fromStatus: ticket.status,
          toStatus: "REOPENED",
          changedById: req.auth!.userId,
          reason: parsed.reason,
        },
      });
      return t;
    });

    await scheduleSlaCheckJob({ ticketId: ticket.id, scheduledFor: resolutionDueAt, idempotencyKey });
    const managers = await getManagerIds(ticket.organizationId);
    await notifyUsers({
      userIds: [...managers, ...ticket.assignments.filter((a) => a.isActive).map((a) => a.technicianId)],
      organizationId: ticket.organizationId,
      ticketId: ticket.id,
      eventType: "TICKET_REOPENED",
      title: `Ticket Reopened: ${ticket.ticketNumber}`,
      body: parsed.reason,
    });

    return sendSuccess(res, "Ticket reopened.", updated);
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post("/:id/comments", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const parsed = createCommentSchema.parse(req.body);
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);

    // Students cannot create internal staff notes
    const isInternal = req.auth!.role === "STUDENT" ? false : parsed.isInternal;
    const comment = await prisma.ticketComment.create({
      data: {
        ticketId: ticket.id,
        authorId: req.auth!.userId,
        body: parsed.body,
        isInternal,
      },
      include: { author: { select: { id: true, fullName: true } } },
    });

    if (!isInternal) {
      const techIds = ticket.assignments.filter((a) => a.isActive).map((a) => a.technicianId);
      const recipients = [ticket.reporterId, ...techIds].filter((id) => id !== req.auth!.userId);
      await notifyUsers({
        userIds: recipients,
        organizationId: ticket.organizationId,
        ticketId: ticket.id,
        eventType: "COMMENT_ADDED",
        title: `New Comment on ${ticket.ticketNumber}`,
        body: parsed.body.slice(0, 140),
      });
    }

    return sendSuccess(res, "Comment posted.", comment, 201);
  } catch (err) {
    return next(err);
  }
});

ticketsRouter.post("/:id/feedback", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const parsed = submitFeedbackSchema.parse(req.body);
    const ticket = await loadAuthorizedTicket(String(req.params.id), req.auth!);
    if (ticket.reporterId !== req.auth!.userId && req.auth!.role === "STUDENT") {
      throw new AppError("FORBIDDEN", "Only the reporter can submit feedback.", 403);
    }
    if (!["RESOLVED", "CLOSED"].includes(ticket.status)) {
      throw new AppError("NOT_CLOSED", "Feedback can only be submitted after resolution.", 400);
    }

    const closureCycle = ticket.reopenCount + 1;
    const feedback = await prisma.feedback.create({
      data: {
        ticketId: ticket.id,
        userId: req.auth!.userId,
        closureCycle,
        rating: parsed.rating,
        comments: parsed.comments,
        issueFixed: parsed.issueFixed,
        wouldReportAgain: parsed.wouldReportAgain,
      },
    });
    return sendSuccess(res, "Thank you for your feedback.", feedback, 201);
  } catch (err) {
    return next(err);
  }
});

// PostgreSQL cascades ticket-owned rows. Notifications have no ticket FK.
ticketsRouter.delete(
  "/:id",
  requireAuth,
  requireOrgContext,
  requireRoles("STUDENT"),
  async (req, res, next) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id);
      const where = { id, organizationId: auth.organizationId!, reporterId: auth.userId };
      const files = await prisma.$transaction(
        async (tx) => {
          const ticket = await tx.ticket.findFirst({
            where,
            select: {
              slaJobs: { select: { idempotencyKey: true } },
              attachments: { select: { storageKey: true } },
            },
          });
          if (!ticket) throw new AppError("TICKET_NOT_FOUND", "Complaint not found.", 404);
          const removed = await tx.ticket.deleteMany({ where });
          if (!removed.count) throw new AppError("TICKET_NOT_FOUND", "Complaint not found.", 404);
          await tx.notification.deleteMany({
            where: { ticketId: id, organizationId: auth.organizationId },
          });
          await tx.auditLog.create({
            data: {
              organizationId: auth.organizationId,
              actorId: auth.userId,
              action: "TICKET_DELETED",
              entityType: "Ticket",
              entityId: id,
            },
          });
          return ticket;
        },
        { isolationLevel: "Serializable" },
      );
      const cleanup = await Promise.allSettled([
        cancelTicketJobs(
          id,
          files.slaJobs.map((job) => job.idempotencyKey),
        ),
        ...files.attachments.map((f) => deleteStoredFile(f.storageKey)),
      ]);
      if (cleanup.some((result) => result.status === "rejected"))
        logger.warn("Ticket cleanup requires follow-up", { ticketId: id });
      await tryDispatch(auth.organizationId!, auth.userId);
      return sendSuccess(res, "Complaint deleted.", { id });
    } catch (error) {
      return next(error);
    }
  },
);
