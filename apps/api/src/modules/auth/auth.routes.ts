import { getEmailTransporter } from "../notifications/notification.service.js";
import crypto from "crypto";
import { Router, type Response } from "express";
import argon2 from "argon2";
import {
  forgotPasswordSchema,
  joinOrganizationSchema,
  loginSchema,
  registerSchema,
  createOrganizationSchema,
  resetPasswordSchema,
} from "@campusfix/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { AppError, sendSuccess } from "../../config/errors.js";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  requireAuth,
  signAccessToken,
} from "../../middleware/auth.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { writeAuditLog } from "../audit/audit.service.js";
import { logger } from "../../config/logger.js";

export const authRouter = Router();

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  res.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    maxAge: 15 * 60 * 1000,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: "lax",
    path: "/api/v1/auth",
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

function rememberPlace(res:Response, id:string|null) {
  res.cookie("cf_place", id ?? "", {httpOnly:true,secure:env.COOKIE_SECURE,sameSite:"lax",path:"/api/v1/auth",maxAge:env.REFRESH_TOKEN_TTL_DAYS*86400000});
}
function clearAuthCookies(res: Response) {
  res.clearCookie("cf_place",{path:"/api/v1/auth"});
  res.clearCookie(ACCESS_COOKIE, { path: "/" });
  res.clearCookie(REFRESH_COOKIE, { path: "/api/v1/auth" });
}

async function issueSessionTokens(
  user: { id: string; email: string; isPlatformAdmin: boolean },
  orgId: string | null,
  role: "STUDENT" | "TECHNICIAN" | "FACILITY_MANAGER" | "ORG_ADMIN" | "SUPER_ADMIN",
  meta: { userAgent?: string; ipAddress?: string }
) {
  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    orgId,
    role,
    isPlatformAdmin: user.isPlatformAdmin,
  });

  const rawRefresh = crypto.randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawRefresh),
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 200),
      ipAddress: meta.ipAddress?.slice(0, 64),
    },
  });

  return { accessToken, refreshToken: rawRefresh };
}

const registration = registerSchema.extend({
  ownerRequest: createOrganizationSchema.pick({ name: true, city: true, placeType: true }).required().optional(),
});

authRouter.post(
  "/register",
  rateLimit({ prefix: "auth_register", limit: 15, windowSeconds: 60 }),
  async (req, res, next) => {
    try {
      const parsed = registration.parse(req.body);
      if (parsed.ownerRequest && parsed.organizationCode)
        throw new AppError("INVALID_REQUEST", "Apply for a place separately from joining one.", 400);
      const existing = await prisma.user.findUnique({ where: { email: parsed.email } });
      if (existing) {
        throw new AppError("EMAIL_EXISTS", "An account with this email already exists.", 409);
      }

      const passwordHash = await argon2.hash(parsed.password, { type: argon2.argon2id });

      let joinedOrg: { id: string; name: string } | null = null;
      let assignedRole: "STUDENT" | "TECHNICIAN" | "FACILITY_MANAGER" | "ORG_ADMIN" = "STUDENT";

      let invitationId:string|undefined;
      let specialtyId:string|null=null;
      if (parsed.organizationCode) {
        const code = parsed.organizationCode.trim().toUpperCase();
        const inv = await prisma.invitation.findFirst({
          where: { code, usedAt: null, expiresAt: { gt: new Date() } },
          include: { organization: true },
        });
        if (inv && inv.organization.status === "ACTIVE") {
          if(inv.email && inv.email.toLowerCase()!==parsed.email.toLowerCase()) throw new AppError("INVALID_CODE","Use the email address this invitation was issued to.",400);
          invitationId=inv.id;
          if(inv.roleKey==="TECHNICIAN") specialtyId=inv.specialtyId;
          joinedOrg = { id: inv.organizationId, name: inv.organization.name };
          assignedRole =
            inv.roleKey === "SUPER_ADMIN" ? "STUDENT" : inv.roleKey;
        } else {
          const org = await prisma.organization.findFirst({
            where: { joinCode: code, status: "ACTIVE" },
          });
          if (!org) {
            throw new AppError("INVALID_ORG_CODE", "Invalid or inactive organization code.", 400);
          }
          joinedOrg = { id: org.id, name: org.name };
        }
      }

      const user = await prisma.$transaction(async (tx) => {
        if(invitationId){
          const claimed=await tx.invitation.updateMany({where:{id:invitationId,usedAt:null,expiresAt:{gt:new Date()}},data:{usedAt:new Date()}});
          if(!claimed.count)throw new AppError("INVALID_CODE","This invitation has expired or was already used.",400);
        }
        const created = await tx.user.create({
          data: {
            fullName: parsed.fullName,
            email: parsed.email,
            phone: parsed.phone,
            ownerRequest: parsed.ownerRequest ? { create: parsed.ownerRequest } : undefined,
            passwordHash,
            status: "ACTIVE",
          },
        });

        if (joinedOrg) {
          const roleRecord = await tx.role.findUniqueOrThrow({ where: { key: assignedRole } });
          await tx.organizationMembership.create({
            data: {
              organizationId: joinedOrg.id,
              userId: created.id,
              roleId: roleRecord.id, specialtyId,
            },
          });
        }
        return created;
      });

      const tokens = await issueSessionTokens(
        user,
        joinedOrg?.id ?? null,
        assignedRole,
        { userAgent: req.headers["user-agent"], ipAddress: req.ip }
      );
      setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
      rememberPlace(res,joinedOrg?.id??null);

      await writeAuditLog({
        organizationId: joinedOrg?.id ?? null,
        actorId: user.id,
        action: "USER_REGISTERED",
        entityType: "User",
        entityId: user.id,
        ipAddress: req.ip,
      });

      return sendSuccess(res,
        "Account registered successfully.",
        {
          user: {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            role: assignedRole,
            organizationId: joinedOrg?.id ?? null,
            organizationName: joinedOrg?.name ?? null,
          },
          accessToken: tokens.accessToken,
        },
        201
      );
    } catch (err) {
      return next(err);
    }
  }
);

authRouter.post(
  "/login",
  rateLimit({ prefix: "auth_login", limit: 20, windowSeconds: 60 }),
  async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { email: parsed.email },
        include: {
          ownerRequest: { select: { status: true } },
          memberships: {
            where: { isActive: true },
            include: {
              role: true,
              organization: { select: { id: true, name: true, status: true } },
            },
            orderBy: { joinedAt: "asc" },
          },
        },
      });

      if (!user) {
        throw new AppError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
      }

      if (user.lockedUntil && user.lockedUntil > new Date()) {
        throw new AppError(
          "ACCOUNT_LOCKED",
          "Account temporarily locked due to failed login attempts. Try again later.",
          429
        );
      }

      const validPassword = await argon2.verify(user.passwordHash, parsed.password);
      if (!validPassword) {
        const nextCount = user.failedLoginCount + 1;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginCount: nextCount,
            lockedUntil: nextCount >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
          },
        });
        throw new AppError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
      }

      if (user.status === "SUSPENDED") {
        throw new AppError("ACCOUNT_SUSPENDED", "Your account has been suspended.", 403);
      }

      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null },
      });

      const membership = user.memberships.find(m=>m.organization.status==="ACTIVE") ?? user.memberships[0] ?? null;
      rememberPlace(res,membership?.organizationId??null);
      const role = user.isPlatformAdmin ? "SUPER_ADMIN" : (membership?.role.key ?? "STUDENT");

      const tokens = await issueSessionTokens(
        user,
        membership?.organizationId ?? null,
        role,
        { userAgent: req.headers["user-agent"], ipAddress: req.ip }
      );
      setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

      await writeAuditLog({
        organizationId: membership?.organizationId ?? null,
        actorId: user.id,
        action: "USER_LOGIN",
        entityType: "User",
        entityId: user.id,
        ipAddress: req.ip,
      });

      return sendSuccess(res, "Logged in successfully.", {
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role,
          isPlatformAdmin: user.isPlatformAdmin,
          organizationId: membership?.organizationId ?? null,
          organizationName: membership?.organization.name ?? null,
          ownerStatus: user.ownerRequest?.status ?? null,
        },
        accessToken: tokens.accessToken,
      });
    } catch (err) {
      return next(err);
    }
  }
);

authRouter.post("/refresh", async (req, res, next) => {
  try {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE] ?? req.body?.refreshToken;
    if (!rawRefresh || typeof rawRefresh !== "string") {
      throw new AppError("MISSING_REFRESH_TOKEN", "Refresh token required.", 401);
    }

    const tokenHash = hashToken(rawRefresh);
    const existing = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            memberships: {
              where: { isActive: true },
              include: { role: true },
              orderBy: { joinedAt: "asc" },
            },
          },
        },
      },
    });

    if (!existing || existing.revokedAt || existing.expiresAt < new Date()) {
      clearAuthCookies(res);
      throw new AppError("INVALID_REFRESH_TOKEN", "Refresh session expired. Please log in.", 401);
    }

    if (existing.user.status === "SUSPENDED") {
      throw new AppError("ACCOUNT_SUSPENDED", "Your account has been suspended.", 403);
    }

    // Rotate refresh token atomically
    await prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    const membership = existing.user.memberships.find(m=>m.organizationId===req.cookies?.cf_place) ?? existing.user.memberships[0] ?? null;
    const role = existing.user.isPlatformAdmin ? "SUPER_ADMIN" : (membership?.role.key ?? "STUDENT");

    const rotated = await issueSessionTokens(
      existing.user,
      membership?.organizationId ?? null,
      role,
      { userAgent: req.headers["user-agent"], ipAddress: req.ip }
    );
    setAuthCookies(res, rotated.accessToken, rotated.refreshToken);

    return sendSuccess(res, "Session refreshed.", { accessToken: rotated.accessToken });
  } catch (err) {
    return next(err);
  }
});

authRouter.post("/logout", async (req, res, next) => {
  try {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE];
    if (typeof rawRefresh === "string") {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(rawRefresh), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    clearAuthCookies(res);
    return sendSuccess(res, "Logged out successfully.", { loggedOut: true });
  } catch (err) {
    return next(err);
  }
});

authRouter.post(
  "/forgot-password",
  rateLimit({ prefix: "auth_forgot", limit: 10, windowSeconds: 60 }),
  async (req, res, next) => {
    try {
      const parsed = forgotPasswordSchema.parse(req.body);
      const user = await prisma.user.findUnique({ where: { email: parsed.email } });
      if (user) {
        const rawToken = crypto.randomBytes(32).toString("hex");
        await prisma.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash: hashToken(rawToken),
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          },
        });
        const mail = getEmailTransporter();
        if (mail) {
          const link = new URL("/reset-password", env.WEB_URL);
          link.hash = rawToken;
          await mail.sendMail({
            from: env.SMTP_FROM, to: user.email, subject: "Reset your CampusFix password",
            text: "Use this link within one hour to reset your password. If you did not request this, ignore this email.\n\n" + link.href,
          }).catch(() => logger.warn("Password reset email delivery failed"));
        }
      }
      // Never leak whether email exists
      return sendSuccess(res,
        "If an account exists for that email, a password reset link has been issued.",
        { requested: true }
      );
    } catch (err) {
      return next(err);
    }
  }
);

authRouter.post("/reset-password", async (req, res, next) => {
  try {
    const parsed = resetPasswordSchema.parse(req.body);
    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(parsed.token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new AppError("INVALID_RESET_TOKEN", "Reset token is invalid or expired.", 400);
    }

    const passwordHash = await argon2.hash(parsed.password, { type: argon2.argon2id });
    await prisma.$transaction(async tx => {
      const used = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() }
      });
      if (!used.count) throw new AppError("INVALID_RESET_TOKEN", "Reset token is invalid or expired.", 400);
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
      await tx.passwordResetToken.updateMany({where:{userId:record.userId,usedAt:null},data:{usedAt:new Date()}});
      await tx.refreshToken.updateMany({ where: { userId: record.userId }, data: { revokedAt: new Date() } });
    });

    return sendSuccess(res, "Password updated successfully. Please log in.", { reset: true });
  } catch (err) {
    return next(err);
  }
});

authRouter.get("/me", requireAuth, async (req, res, next) => {
  try {
    const org = req.auth!.organizationId
      ? await prisma.organization.findUnique({
          where: { id: req.auth!.organizationId },
          select: { id: true, name: true, slug: true, joinCode: true, status: true, ownerRequest: { select: { userId: true } } },
        })
      : null;

    const places=req.auth!.role==="STUDENT"?await prisma.organization.findMany({
      where:{status:"ACTIVE",memberships:{some:{userId:req.auth!.userId,isActive:true,role:{key:"STUDENT"}}}},
      select:{id:true,name:true,city:true},orderBy:{name:"asc"}
    }):[];
    return sendSuccess(res, "Profile loaded.", {
      user: {
        id: req.auth!.userId,
        email: req.auth!.email,
        fullName: req.auth!.fullName,
        role: req.auth!.role,
        isPlatformAdmin: req.auth!.isPlatformAdmin,
        departmentId: req.auth!.departmentId,
        hasOwnerRequest: org?.ownerRequest?.userId === req.auth!.userId,
        organization: org ? { ...org, ownerRequest: undefined } : null,
        places,
      },
    });
  } catch (err) {
    return next(err);
  }
});

authRouter.post("/join-organization", requireAuth, rateLimit({prefix:"join_place",limit:15,windowSeconds:60}), async (req, res, next) => {
  try {
    if (await prisma.ownerRequest.findUnique({ where: { userId: req.auth!.userId }, select: { id: true } }))
      throw new AppError("OWNER_ACCOUNT", "Use a student account to join another place.", 403);
    const placeId=typeof req.body?.placeId==="string"?req.body.placeId:null;
    if(placeId){
      const place=await prisma.organizationMembership.findFirst({
        where:{userId:req.auth!.userId,organizationId:placeId,isActive:true,role:{key:"STUDENT"},organization:{status:"ACTIVE"}}
      });
      if(!place||req.auth!.role!=="STUDENT")throw new AppError("INVALID_PLACE","Join this place with its code first.",403);
      const token=signAccessToken({sub:req.auth!.userId,email:req.auth!.email,orgId:placeId,role:"STUDENT",isPlatformAdmin:false});
      res.cookie(ACCESS_COOKIE,token,{httpOnly:true,secure:env.COOKIE_SECURE,sameSite:"lax",path:"/",maxAge:900000});
      rememberPlace(res,placeId);
      return sendSuccess(res,"Place selected.",{organizationId:placeId,role:"STUDENT"});
    }
    const parsed = joinOrganizationSchema.parse(req.body);
    const code = parsed.code.toUpperCase();

    const inv = await prisma.invitation.findFirst({
      where: { code, usedAt: null, expiresAt: { gt: new Date() } },
      include: { organization: true },
    });

    if(inv?.email && inv.email.toLowerCase()!==req.auth!.email.toLowerCase())throw new AppError("INVALID_CODE","This invite belongs to another email.",403);
    if(req.auth!.role==="STUDENT" && inv && inv.roleKey!=="STUDENT")throw new AppError("INVALID_CODE","Use a student code to join another place.",400);
    const org = inv
      ? inv.organization
      : await prisma.organization.findFirst({ where: { joinCode: code, status: "ACTIVE" } });

    if (!org || org.status !== "ACTIVE") {
      throw new AppError("INVALID_CODE", "Invalid or expired organization/invite code.", 400);
    }

    const roleKey = inv && inv.roleKey !== "SUPER_ADMIN" ? inv.roleKey : "STUDENT";
    const role = await prisma.role.findUniqueOrThrow({ where: { key: roleKey } });

    await prisma.$transaction(async (tx) => {
      const joined=await tx.organizationMembership.upsert({
        where: {
          organizationId_userId: { organizationId: org.id, userId: req.auth!.userId },
        },
        update: {},
        create: {
          organizationId: org.id,
          userId: req.auth!.userId,
          roleId: role.id,
          specialtyId: roleKey==="TECHNICIAN" ? inv?.specialtyId : null,
        },
      });
      if(!joined.isActive||joined.roleId!==role.id)throw new AppError("INVALID_PLACE","Please contact the manager about your membership.",403);
      if (inv) {
        const claimed=await tx.invitation.updateMany({ where: { id: inv.id,usedAt:null,expiresAt:{gt:new Date()} }, data: { usedAt: new Date() } });
        if(!claimed.count)throw new AppError("INVALID_CODE","This invite has already been used.",400);
      }
    });

    const accessToken = signAccessToken({
      sub: req.auth!.userId,
      email: req.auth!.email,
      orgId: org.id,
      role: req.auth!.isPlatformAdmin ? "SUPER_ADMIN" : roleKey,
      isPlatformAdmin: req.auth!.isPlatformAdmin,
    });
    res.cookie(ACCESS_COOKIE, accessToken, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: "lax",
      path: "/",
      maxAge: 15 * 60 * 1000,
    });

    rememberPlace(res,org.id);
    return sendSuccess(res, "Joined organization successfully.", {
      organizationId: org.id,
      organizationName: org.name,
      role: roleKey,
    });
  } catch (err) {
    return next(err);
  }
});
