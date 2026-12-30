import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { AppError, sendSuccess } from "../../config/errors.js";
import {
  requireAuth,
  requireOrgContext,
  requireRoles,
} from "../../middleware/auth.js";
import { busyStatuses } from "../tickets/dispatch.js";
import { disconnectStaff } from "../notifications/sse.js";

export const staffRouter = Router();
const guard = [requireAuth, requireOrgContext, requireRoles("ORG_ADMIN")];
const staffRoles = ["TECHNICIAN", "FACILITY_MANAGER"] as const;

staffRouter.get("/staff", ...guard, async (req, res, next) => {
  try {
    const organizationId = req.auth!.organizationId!;
    const items = await prisma.organizationMembership.findMany({
      where: { organizationId, role: { key: { in: [...staffRoles] } } },
      select: {
        id: true,
        isActive: true,
        availableUntil: true,
        role: { select: { key: true } },
        specialty: { select: { name: true } },
        user: {
          select: {
            fullName: true,
            email: true,
            assignedTickets: {
              where: {
                isActive: true,
                ticket: { organizationId, status: { in: busyStatuses } },
              },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
      orderBy: { joinedAt: "desc" },
    });
    res.set("Cache-Control", "private, no-store");
    return sendSuccess(res, "Staff loaded.", {
      items: items.map((m) => ({
        id: m.id,
        name: m.user.fullName,
        email: m.user.email,
        active: m.isActive,
        role: m.role.key,
        specialty: m.specialty?.name,
        busy: !!m.user.assignedTickets.length,
        onDuty: !!m.availableUntil && m.availableUntil > new Date(),
      })),
    });
  } catch (e) {
    next(e);
  }
});

staffRouter.patch("/staff/:id", ...guard, async (req, res, next) => {
  try {
    const { action } = z
      .object({ action: z.enum(["activate", "deactivate", "remove"]) })
      .parse(req.body);
    const organizationId = req.auth!.organizationId!;
    const userId = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id"=${organizationId} FOR UPDATE`;
        const member = await tx.organizationMembership.findFirst({
          where: {
            id: String(req.params.id),
            organizationId,
            role: { key: { in: [...staffRoles] } },
            user: { isPlatformAdmin: false },
          },
        });
        if (!member)
          throw new AppError("NOT_FOUND", "Staff member not found.", 404);
        if (
          action !== "activate" &&
          (await tx.ticketAssignment.findFirst({
            where: {
              technicianId: member.userId,
              isActive: true,
              ticket: { organizationId, status: { in: busyStatuses } },
            },
          }))
        )
          throw new AppError(
            "ACTIVE_REPAIRS",
            "Reassign or finish this technician’s active repairs first.",
            409,
          );
        if (action === "remove")
          await tx.organizationMembership.delete({ where: { id: member.id } });
        else if (member.isActive !== (action === "activate"))
          await tx.organizationMembership.update({
            where: { id: member.id },
            data: { isActive: action === "activate", availableUntil: null },
          });
        await tx.auditLog.create({
          data: {
            organizationId,
            actorId: req.auth!.userId,
            action: "STAFF_" + action.toUpperCase(),
            entityType: "OrganizationMembership",
            entityId: member.id,
            details: { userId: member.userId },
          },
        });
        return member.userId;
      },
      { isolationLevel: "Serializable" },
    );
    if (action !== "activate") disconnectStaff(userId, organizationId);
    return sendSuccess(res, "Staff updated.", { action });
  } catch (e) {
    next(e);
  }
});
