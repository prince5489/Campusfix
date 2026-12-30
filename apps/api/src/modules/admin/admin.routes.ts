import QRCode from "qrcode";
import {z} from "zod";
import {env} from "../../config/env.js";
import {AppError} from "../../config/errors.js";
import {staffRouter} from "./staff.js";
import { demoEmails } from "../../config/demo.js";
import { ownerRouter, placeCategories, makeJoinCode } from "./owners.js";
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
adminRouter.use(ownerRouter);
adminRouter.use(staffRouter);

// --- Organization Admin endpoints ---
adminRouter.get(
  "/invitations",
  requireAuth,
  requireOrgContext,
  requireRoles("ORG_ADMIN", "SUPER_ADMIN"),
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
      const parsed = createInvitationSchema.extend({specialtyId:z.string().min(1).optional()}).parse(req.body);
      if (!req.auth!.organizationId) throw new AppError("NO_PLACE","Select a place first.");
      if (parsed.specialtyId && (parsed.roleKey !== "TECHNICIAN" || !(await prisma.ticketCategory.findFirst({
        where:{id:parsed.specialtyId,organizationId:req.auth!.organizationId}
      })))) throw new AppError("INVALID_SPECIALTY","Select a specialty from this place.");
      if(parsed.email && await prisma.user.findUnique({where:{email:parsed.email}}))
        throw new AppError("EMAIL_EXISTS","Use an email that is not already registered.",409);
      const code = `CF-${crypto.randomBytes(16).toString("hex").toUpperCase()}`;
      const link = new URL("/register#join="+code,env.WEB_URL).href;
      const qr = await QRCode.toDataURL(link,{width:480,margin:4});
      const inv = await prisma.invitation.create({
        data: {
          organizationId: req.auth!.organizationId!,
          code,
          email: parsed.email,
          roleKey: parsed.roleKey,
          specialtyId: parsed.specialtyId,
          createdById: req.auth!.userId,
          expiresAt: new Date(Date.now() + parsed.expiresInDays * 24 * 60 * 60 * 1000),
        },
      });
      return sendSuccess(res, "Invitation code created.", {...inv,link,qr}, 201);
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
    const categories = placeCategories(placeType);
    async function createCampus(attempt = 1): Promise<import("@prisma/client").Organization> {
      const joinCode = makeJoinCode();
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
    res.set("Cache-Control", "private, no-store");
    const [orgs, users, tickets, testAccounts] = await Promise.all([
      prisma.organization.count(),
      prisma.user.count(),
      prisma.ticket.count(),
      prisma.user.findMany({
        where: {email:{in:demoEmails}},
        select: { email:true, fullName:true },
        orderBy: { email:"asc" },
      }),
    ]);
    return sendSuccess(res, "Platform health nominal.", {
      database: "connected",
      redis: isRedisAvailable() ? "connected" : "fallback-in-process",
      activeSseClients: getActiveSseClientCount(),
      totals: { orgs, users, tickets },
      testAccounts,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return next(err);
  }
});
