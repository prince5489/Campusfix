import { Router } from "express";
import { createSlaPolicySchema } from "@campusfix/shared";
import { prisma } from "../../config/prisma.js";
import { sendSuccess } from "../../config/errors.js";
import { requireAuth, requireOrgContext, requireRoles } from "../../middleware/auth.js";

export const slaRouter = Router();

slaRouter.get("/sla-policies", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const items = await prisma.slaPolicy.findMany({
      where: { organizationId: req.auth!.organizationId! },
      include: { category: { select: { id: true, name: true } } },
      orderBy: [{ priority: "asc" }],
    });
    return sendSuccess(res, "SLA policies loaded.", { items });
  } catch (err) {
    return next(err);
  }
});

slaRouter.post(
  "/sla-policies",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createSlaPolicySchema.parse(req.body);
      const policy = await prisma.slaPolicy.create({
        data: { organizationId: req.auth!.organizationId!, ...parsed },
      });
      return sendSuccess(res, "SLA policy created.", policy, 201);
    } catch (err) {
      return next(err);
    }
  }
);

slaRouter.get("/escalations", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const items = await prisma.escalation.findMany({
      where: { ticket: { organizationId: req.auth!.organizationId! } },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        ticket: {
          select: {
            id: true,
            ticketNumber: true,
            title: true,
            priority: true,
            status: true,
            resolutionDueAt: true,
          },
        },
      },
    });
    return sendSuccess(res, "Escalations loaded.", { items });
  } catch (err) {
    return next(err);
  }
});
