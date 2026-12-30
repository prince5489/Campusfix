import { Router } from "express";
import { createAssetSchema, createMaintenanceScheduleSchema } from "@campusfix/shared";
import { prisma } from "../../config/prisma.js";
import { AppError, sendSuccess } from "../../config/errors.js";
import { requireAuth, requireOrgContext, requireRoles } from "../../middleware/auth.js";

export const assetsRouter = Router();

assetsRouter.get("/", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const assets = await prisma.asset.findMany({
      where: { organizationId: req.auth!.organizationId! },
      orderBy: { createdAt: "desc" },
      include: {
        building: { select: { id: true, name: true } },
        room: { select: { id: true, name: true, code: true } },
        schedules: { orderBy: { nextDueAt: "asc" } },
        _count: { select: { tickets: true } },
      },
    });
    return sendSuccess(res, "Assets loaded.", { items: assets });
  } catch (err) {
    return next(err);
  }
});

assetsRouter.post(
  "/",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createAssetSchema.parse(req.body);
      const asset = await prisma.asset.create({
        data: {
          organizationId: req.auth!.organizationId!,
          assetCode: parsed.assetCode,
          name: parsed.name,
          category: parsed.category,
          buildingId: parsed.buildingId,
          roomId: parsed.roomId,
          status: parsed.status,
          installedAt: parsed.installedAt ? new Date(parsed.installedAt) : null,
          warrantyExpiresAt: parsed.warrantyExpiresAt ? new Date(parsed.warrantyExpiresAt) : null,
          notes: parsed.notes,
        },
      });
      return sendSuccess(res, "Asset registered.", asset, 201);
    } catch (err) {
      return next(err);
    }
  }
);

assetsRouter.post(
  "/:id/schedules",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const asset = await prisma.asset.findFirst({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId! },
      });
      if (!asset) throw new AppError("NOT_FOUND", "Asset not found in your organization.", 404);
      const parsed = createMaintenanceScheduleSchema.parse(req.body);
      const sched = await prisma.assetMaintenanceSchedule.create({
        data: {
          assetId: asset.id,
          departmentId: parsed.departmentId,
          categoryId: parsed.categoryId,
          title: parsed.title,
          intervalDays: parsed.intervalDays,
          nextDueAt: new Date(parsed.nextDueAt),
        },
      });
      return sendSuccess(res, "Preventive maintenance schedule created.", sched, 201);
    } catch (err) {
      return next(err);
    }
  }
);
