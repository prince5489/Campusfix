import crypto from "node:crypto";
import { Router } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { AppError, sendSuccess } from "../../config/errors.js";
import { requireAuth, requireSuperAdmin } from "../../middleware/auth.js";

export function makeJoinCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(
    { length: 8 },
    () => alphabet[crypto.randomInt(alphabet.length)],
  ).join("");
}

export function placeCategories(placeType: string) {
  return [
    ["Water and plumbing", "plumbing-water"],
    ["Power and lighting", "electrical"],
    ["Wi-Fi and internet", "network-it"],
    ["AC and ventilation", "hvac-ac"],
    ["Cleaning and waste", "cleaning-sanitation"],
    ["Furniture and repairs", "furniture-civil"],
    ["Safety and security", "security-safety"],
    ["Other", "other"],
    ...(placeType === "INSTITUTE"
      ? [["Lab equipment", "lab-equipment"]]
      : [
          ["Food and mess", "food"],
          ["Laundry", "laundry"],
        ]),
  ] as [string, string][];
}

export const ownerRouter = Router();
ownerRouter.get("/owner-requests/me", requireAuth, async (req, res, next) => {
  try {
    const item = await prisma.ownerRequest.findUnique({
      where: { userId: req.auth!.userId },
      select: {
        name: true,
        city: true,
        status: true,
        organizationId: true,
        joinQr: true,
      },
    });
    if (!item) throw new AppError("NOT_FOUND", "No application found.", 404);
    const canShare =
      req.auth!.role === "ORG_ADMIN" &&
      req.auth!.organizationId === item.organizationId &&
      req.auth!.organizationStatus === "ACTIVE";
    res.set("Cache-Control", "private, no-store");
    return sendSuccess(res, "Application status.", {
      name: item.name,
      city: item.city,
      status: item.status,
      joinQr: canShare ? item.joinQr : null,
    });
  } catch (err) {
    return next(err);
  }
});

ownerRouter.get(
  "/owner-requests",
  requireAuth,
  requireSuperAdmin,
  async (_req, res, next) => {
    try {
      const items = await prisma.ownerRequest.findMany({
        where: { status: "PENDING" },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          city: true,
          placeType: true,
          createdAt: true,
          user: { select: { email: true, fullName: true } },
        },
      });
      res.set("Cache-Control", "private, no-store");
      return sendSuccess(res, "Pending applications.", { items });
    } catch (err) {
      return next(err);
    }
  },
);

ownerRouter.patch(
  "/owner-requests/:id",
  requireAuth,
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const { status } = z
        .object({ status: z.enum(["APPROVED", "REJECTED"]) })
        .parse(req.body);
      const id = String(req.params.id);
      const joinCode = status === "APPROVED" ? makeJoinCode() : null;
      const joinQr = joinCode
        ? await QRCode.toDataURL(
            new URL("/register#join=" + joinCode, env.WEB_URL).href,
            { width: 480, margin: 4 },
          )
        : null;
      const result = await prisma.$transaction(async (tx) => {
        // Claim the pending row once. Any failure rolls the decision and all grants back together.
        const changed = await tx.ownerRequest.updateMany({
          where: { id, status: "PENDING" },
          data: { status, reviewedAt: new Date() },
        });
        if (!changed.count)
          throw new AppError(
            "ALREADY_REVIEWED",
            "This request is no longer pending.",
            409,
          );
        const request = await tx.ownerRequest.findUniqueOrThrow({
          where: { id },
          include: { user: { select: { email: true, status: true } } },
        });
        let organizationId: string | null = null;
        if (joinCode) {
          if (request.user.status !== "ACTIVE")
            throw new AppError(
              "INACTIVE_OWNER",
              "The owner account is inactive.",
              409,
            );
          const role = await tx.role.findUniqueOrThrow({
            where: { key: "ORG_ADMIN" },
          });
          const org = await tx.organization.create({
            data: {
              name: request.name,
              city: request.city,
              contactEmail: request.user.email,
              slug: "place-" + crypto.randomUUID(),
              status: "ACTIVE",
              joinCode,
              buildings: {
                create: {
                  name: request.name,
                  code: "MAIN",
                  buildingType: request.placeType,
                },
              },
              categories: {
                create: placeCategories(request.placeType).map(
                  ([name, slug]) => ({ name, slug }),
                ),
              },
              memberships: {
                create: { userId: request.userId, roleId: role.id },
              },
            },
          });
          organizationId = org.id;
          await tx.ownerRequest.update({
            where: { id },
            data: { organizationId, joinQr },
          });
        }
        await tx.auditLog.create({
          data: {
            actorId: req.auth!.userId,
            organizationId,
            entityType: "OwnerRequest",
            entityId: id,
            action: "OWNER_" + status,
          },
        });
        return { status, organizationId, joinCode };
      });
      return sendSuccess(res, "Application reviewed.", result);
    } catch (err) {
      return next(err);
    }
  },
);
