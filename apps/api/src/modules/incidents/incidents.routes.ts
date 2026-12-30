import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/prisma.js";
import { AppError, sendSuccess } from "../../config/errors.js";
import { requireAuth, requireOrgContext, requireRoles } from "../../middleware/auth.js";

export const incidentsRouter = Router();

const createGroupSchema = z.object({
  title: z.string().trim().min(3).max(160),
  summary: z.string().trim().max(1000).optional(),
  ticketIds: z.array(z.string().trim().min(1)).min(2).max(50),
});

incidentsRouter.get("/", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const groups = await prisma.ticketIncidentGroup.findMany({
      where: { organizationId: req.auth!.organizationId! },
      orderBy: { createdAt: "desc" },
      include: {
        members: {
          include: {
            ticket: {
              select: {
                id: true,
                ticketNumber: true,
                title: true,
                status: true,
                priority: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });
    return sendSuccess(res, "Incident groups loaded.", { items: groups });
  } catch (err) {
    return next(err);
  }
});

incidentsRouter.post(
  "/",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createGroupSchema.parse(req.body);
      const orgId = req.auth!.organizationId!;

      const validTickets = await prisma.ticket.findMany({
        where: { id: { in: parsed.ticketIds }, organizationId: orgId },
        select: { id: true },
      });
      if (validTickets.length < 2) {
        throw new AppError("INVALID_TICKETS", "At least 2 tickets from your organization are required.", 400);
      }

      const group = await prisma.$transaction(async (tx) => {
        const created = await tx.ticketIncidentGroup.create({
          data: { organizationId: orgId, title: parsed.title, summary: parsed.summary },
        });
        await tx.incidentGroupMember.createMany({
          data: validTickets.map((t) => ({ groupId: created.id, ticketId: t.id })),
          skipDuplicates: true,
        });
        return created;
      });

      return sendSuccess(res, "Tickets grouped under incident without merging individual IDs.", group, 201);
    } catch (err) {
      return next(err);
    }
  }
);
