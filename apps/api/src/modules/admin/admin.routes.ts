import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { Router } from "express";
import {
  createInvitationSchema,
  createOrganizationSchema,
  updateOrganizationStatusSchema,
} from "@campusfix/shared";
import { prisma } from "../../config/prisma.js";
import { sendSuccess } from "../../config/errors.js";
import {
  requireAuth,
  requireOrgContext,
  requireRoles,
  requireSuperAdmin,
} from "../../middleware/auth.js";
import { isRedisAvailable } from "../../config/redis.js";
import { getActiveSseClientCount } from "../notifications/sse.js";
import { writeAuditLog } from "../audit/audit.service.js";

export const adminRouter = Router();

// --- Organization Admin endpoints ---
adminRouter.get(
  "/invitations",
  requireAuth,
  requireOrgContext,
  requireRoles("ORG_ADMIN", "FACILITY_MANAGER", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const items = await prisma.invitation.findMany({
        where: { organizationId: req.auth!.organizationId! },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return sendSuccess(res, "Invitations loaded.", { items });
    } catch (err) {
      return next(err);
    }
  }
);

adminRouter.post(
  "/invitations",
  requireAuth,
  requireOrgContext,
  requireRoles("ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createInvitationSchema.parse(req.body);
      const code = `CF-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      const inv = await prisma.invitation.create({
        data: {
          organizationId: req.auth!.organizationId!,
          code,
          email: parsed.email,
          roleKey: parsed.roleKey,
          createdById: req.auth!.userId,
          expiresAt: new Date(Date.now() + parsed.expiresInDays * 24 * 60 * 60 * 1000),
        },
      });
      return sendSuccess(res, "Invitation code created.", inv, 201);
    } catch (err) {
      return next(err);
    }
  }
);

adminRouter.get(
  "/audit-logs",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const items = await prisma.auditLog.findMany({
        where: req.auth!.isPlatformAdmin ? {} : { organizationId: req.auth!.organizationId! },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { actor: { select: { id: true, fullName: true, email: true } } },
      });
      return sendSuccess(res, "Audit logs loaded.", { items });
    } catch (err) {
      return next(err);
    }
  }
);

// --- Super Admin Platform endpoints ---
adminRouter.get("/organizations", requireAuth, requireSuperAdmin, async (_req, res, next) => {
  try {
    const items = await prisma.organization.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { memberships: true, tickets: true, buildings: true } },
      },
    });
    return sendSuccess(res, "Organizations loaded.", { items });
  } catch (err) {
    return next(err);
  }
});

adminRouter.post("/organizations", requireAuth, requireSuperAdmin, async (req, res, next) => {
  try {
    const {placeType,...parsed} = createOrganizationSchema.parse(req.body);
    const adminCode = "CF-" + crypto.randomBytes(10).toString("hex").toUpperCase();
    const categories = [
      ["Water and plumbing","plumbing-water"],["Power and lighting","electrical"],
      ["Wi-Fi and internet","network-it"],["AC and ventilation","hvac-ac"],
      ["Cleaning and waste","cleaning-sanitation"],["Furniture and repairs","furniture-civil"],
      ["Safety and security","security-safety"],["Other","other"],
      ...(placeType==="INSTITUTE" ? [["Lab equipment","lab-equipment"]] :
        [["Food and mess","food"],["Laundry","laundry"]]),
    ] as string[][];
    // Avoid ambiguous characters when students type a code from a noticeboard.
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    async function createCampus(attempt = 1): Promise<import("@prisma/client").Organization> {
      const joinCode = Array.from({ length: 8 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
      try {
        return await prisma.organization.create({
          data: {
            ...parsed, joinCode, status: "ACTIVE",
            buildings:{create:{name:parsed.name, code:"MAIN", buildingType:placeType}},
            categories:{create:categories.map(([name,slug])=>({name:name!,slug:slug!}))},
            ...(parsed.contactEmail && {invitations:{create:{
              roleKey:"ORG_ADMIN",code:adminCode,email:parsed.contactEmail,
              createdById:req.auth!.userId,expiresAt:new Date(Date.now()+14*86400000)
            }}})
          },
        });
      } catch (error) {
        if (attempt < 5 && error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002" && Array.isArray(error.meta?.target) &&
            error.meta.target.includes("joinCode")) {
          return createCampus(attempt + 1);
        }
        throw error;
      }
    }
    const org = await createCampus();
    await writeAuditLog({
      organizationId: org.id,
      actorId: req.auth!.userId,
      action: "ORG_CREATED",
      entityType: "Organization",
      entityId: org.id,
    });
    return sendSuccess(res, "Organization created.", {...org,adminCode:parsed.contactEmail?adminCode:undefined}, 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch(
  "/organizations/:id/status",
  requireAuth,
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const parsed = updateOrganizationStatusSchema.parse(req.body);
      const updated = await prisma.organization.update({
        where: { id: String(req.params.id) },
        data: { status: parsed.status },
      });
      await writeAuditLog({
        organizationId: updated.id,
        actorId: req.auth!.userId,
        action: "ORG_STATUS_UPDATED",
        entityType: "Organization",
        entityId: updated.id,
        details: { status: parsed.status, reason: parsed.reason },
      });
      return sendSuccess(res, "Organization status updated.", updated);
    } catch (err) {
      return next(err);
    }
  }
);

adminRouter.get("/admin/jobs", requireAuth, requireSuperAdmin, async (_req, res, next) => {
  try {
    const items = await prisma.slaJob.findMany({
      orderBy: { scheduledFor: "asc" },
      take: 100,
      include: { ticket: { select: { ticketNumber: true, title: true, status: true } } },
    });
    return sendSuccess(res, "Background SLA jobs loaded.", {
      redisConnected: isRedisAvailable(),
      items,
    });
  } catch (err) {
    return next(err);
  }
});

adminRouter.get("/admin/health", requireAuth, requireSuperAdmin, async (_req, res, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const [orgs, users, tickets] = await Promise.all([
      prisma.organization.count(),
      prisma.user.count(),
      prisma.ticket.count(),
    ]);
    return sendSuccess(res, "Platform health nominal.", {
      database: "connected",
      redis: isRedisAvailable() ? "connected" : "fallback-in-process",
      activeSseClients: getActiveSseClientCount(),
      totals: { orgs, users, tickets },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return next(err);
  }
});
