import { demoRotation } from "../config/demo.js";
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import type { RoleKey } from "@campusfix/shared";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../config/errors.js";

export const ACCESS_COOKIE = "cf_access_token";
export const REFRESH_COOKIE = "cf_refresh_token";

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  isPlatformAdmin: boolean;
  organizationId: string | null;
  organizationStatus: string | null;
  role: RoleKey;
  departmentId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface JwtAccessPayload {
  rotation?: string;
  sub: string;
  email: string;
  orgId?: string | null;
  role: RoleKey;
  isPlatformAdmin?: boolean;
}

export function signAccessToken(payload: JwtAccessPayload): string {
  return jwt.sign({ ...payload, rotation: demoRotation(payload.email) }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions["expiresIn"],
  });
}

function extractAccessToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.[ACCESS_COOKIE];
  return typeof cookieToken === "string" ? cookieToken : null;
}

/**
 * Authenticates the caller, verifies the user is NOT suspended in PostgreSQL,
 * and resolves their authoritative organizationId & role server-side.
 * Never trusts client-provided organization IDs or roles.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractAccessToken(req);
    if (!token) {
      throw new AppError("UNAUTHORIZED", "Authentication required.", 401);
    }

    let decoded: JwtAccessPayload;
    try {
      decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtAccessPayload;
    } catch {
      throw new AppError("INVALID_TOKEN", "Session expired or invalid. Please log in again.", 401);
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      include: {
        memberships: {
          where: { isActive: true },
          include: {
            role: true,
            organization: { select: { id: true, status: true } },
          },
          orderBy: { joinedAt: "asc" },
        },
      },
    });

    if (!user || decoded.rotation !== demoRotation(user.email)) {
      throw new AppError("UNAUTHORIZED", "Account not found.", 401);
    }
    if (user.status === "SUSPENDED") {
      throw new AppError("ACCOUNT_SUSPENDED", "Your account has been suspended.", 403);
    }

    // Choose active membership matching JWT orgId or first active membership
    const membership =
      user.memberships.find((m) => m.organizationId === decoded.orgId) ??
      user.memberships[0] ??
      null;

    if (!user.isPlatformAdmin && membership && membership.organization.status === "SUSPENDED") {
      throw new AppError(
        "ORGANIZATION_SUSPENDED",
        "Your organization is currently suspended.",
        403
      );
    }

    req.auth = {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      isPlatformAdmin: user.isPlatformAdmin,
      organizationId: membership?.organizationId ?? null,
      organizationStatus: membership?.organization.status ?? null,
      role: user.isPlatformAdmin
        ? "SUPER_ADMIN"
        : ((membership?.role.key as RoleKey | undefined) ?? "STUDENT"),
      departmentId: membership?.departmentId ?? null,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireRoles(...allowed: RoleKey[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new AppError("UNAUTHORIZED", "Authentication required.", 401));
    }
    if (req.auth.isPlatformAdmin && allowed.includes("SUPER_ADMIN")) {
      return next();
    }
    if (!allowed.includes(req.auth.role)) {
      return next(
        new AppError("FORBIDDEN", "You do not have permission to perform this action.", 403)
      );
    }
    return next();
  };
}

export function requireOrgContext(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new AppError("UNAUTHORIZED", "Authentication required.", 401));
  }
  if (!req.auth.organizationId && !req.auth.isPlatformAdmin) {
    return next(
      new AppError(
        "NO_ORGANIZATION",
        "You must join an active organization before accessing this resource.",
        403
      )
    );
  }
  return next();
}

export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth || !req.auth.isPlatformAdmin) {
    return next(new AppError("FORBIDDEN", "Super Admin access required.", 403));
  }
  return next();
}
