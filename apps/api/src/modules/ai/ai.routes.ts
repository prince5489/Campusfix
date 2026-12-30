import multer from "multer";
import { transcribe } from "./voice.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { env } from "../../config/env.js";
import { Router } from "express";
import {
  aiAssistantSchema,
  aiSimilarSchema,
  aiTextSchema,
  computeTextSimilarity,
} from "@campusfix/shared";
import { prisma } from "../../config/prisma.js";
import { sendSuccess } from "../../config/errors.js";
import { requireAuth, requireOrgContext, requireRoles } from "../../middleware/auth.js";
import { classifyComplaintWithAI, summarizeComplaintWithAI } from "./ai.service.js";

export const aiRouter = Router();

aiRouter.get("/voice", (_req, res) =>
  sendSuccess(res, "Voice configuration", { local: Boolean(env.WHISPER_BIN && env.WHISPER_MODEL) }),
);
aiRouter.post(
  "/transcribe",
  requireAuth,
  rateLimit({ prefix: "speech", limit: 12, windowSeconds: 60 }),
  multer({ limits: { files: 1, fields: 1, fileSize: 16000 * 2 * 61 } }).single("audio"),
  async (req, res, next) => {
    try {
      const data = await transcribe(req.file?.buffer ?? Buffer.alloc(0), req.body?.language);
      sendSuccess(res, "Voice transcribed", data);
    } catch (error) {
      next(error);
    }
  },
);

aiRouter.post("/classify-complaint", requireAuth, async (req, res, next) => {
  try {
    const parsed = aiTextSchema.parse(req.body);
    const result = await classifyComplaintWithAI(parsed.text);
    return sendSuccess(res, "Complaint analyzed.", result);
  } catch (err) {
    return next(err);
  }
});

aiRouter.post("/summarize-complaint", requireAuth, async (req, res, next) => {
  try {
    const parsed = aiTextSchema.parse(req.body);
    const result = await summarizeComplaintWithAI(parsed.text);
    return sendSuccess(res, "Complaint summarized.", result);
  } catch (err) {
    return next(err);
  }
});

// Privacy-preserving duplicate detection: returns ONLY non-private ticket ID, title, status, similarity
aiRouter.post("/find-similar", requireAuth, requireOrgContext, async (req, res, next) => {
  try {
    const parsed = aiSimilarSchema.parse(req.body);
    const orgId = req.auth!.organizationId!;

    const openTickets = await prisma.ticket.findMany({
      where: {
        organizationId: orgId,
        status: { notIn: ["CLOSED", "CANCELLED","RESOLVED"] },
        ...(req.auth!.role==="STUDENT"?{reporterId:req.auth!.userId}:{}),
        ...(req.auth!.role==="TECHNICIAN"?{assignments:{some:{technicianId:req.auth!.userId,isActive:true}}}:{}),
        ...(parsed.buildingId ? { buildingId: parsed.buildingId } : {}),
        ...(parsed.categoryId ? { categoryId: parsed.categoryId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: {
        id: true,
        ticketNumber: true,
        title: true,
        status: true,
        priority: true,
        building: { select: { name: true } },
        createdAt: true,
      },
    });

    const matches = openTickets
      .map((t) => ({
        ...t,
        similarity: computeTextSimilarity(parsed.text, t.title),
      }))
      .filter((t) => t.similarity >= 0.2)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 5);

    return sendSuccess(res, "Similar unresolved complaints checked.", { matches });
  } catch (err) {
    return next(err);
  }
});

// Contextual Manager Assistant — strictly grounded in authorized org aggregates
aiRouter.post(
  "/manager-assistant",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = aiAssistantSchema.parse(req.body);
      const orgId = req.auth!.organizationId!;
      const q = parsed.question.toLowerCase();

      const [openTickets, overdueCount, byBuilding, byCategory, byDept] = await Promise.all([
        prisma.ticket.count({
          where: { organizationId: orgId, status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } },
        }),
        prisma.ticket.count({
          where: {
            organizationId: orgId,
            status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] },
            resolutionDueAt: { lt: new Date() },
          },
        }),
        prisma.ticket.groupBy({
          by: ["buildingId"],
          where: { organizationId: orgId, status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } },
          _count: { id: true },
          orderBy: { _count: { id: "desc" } },
          take: 5,
        }),
        prisma.ticket.groupBy({
          by: ["categoryId"],
          where: { organizationId: orgId },
          _count: { id: true },
          orderBy: { _count: { id: "desc" } },
          take: 5,
        }),
        prisma.ticket.groupBy({
          by: ["departmentId"],
          where: { organizationId: orgId, status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } },
          _count: { id: true },
          orderBy: { _count: { id: "desc" } },
          take: 5,
        }),
      ]);

      const [buildings, categories, departments] = await Promise.all([
        prisma.building.findMany({ where: { organizationId: orgId }, select: { id: true, name: true } }),
        prisma.ticketCategory.findMany({
          where: { organizationId: orgId },
          select: { id: true, name: true },
        }),
        prisma.department.findMany({
          where: { organizationId: orgId },
          select: { id: true, name: true },
        }),
      ]);
      const bMap = new Map(buildings.map((b) => [b.id, b.name]));
      const cMap = new Map(categories.map((c) => [c.id, c.name]));
      const dMap = new Map(departments.map((d) => [d.id, d.name]));

      const topBuilding = byBuilding[0];
      const topCategory = byCategory[0];
      const topDept = byDept[0];

      let answer = `Your organization currently has ${openTickets} open complaint(s) and ${overdueCount} overdue ticket(s).`;
      if (q.includes("building") || q.includes("location") || q.includes("water")) {
        answer = topBuilding
          ? `${bMap.get(topBuilding.buildingId ?? "") ?? "Unknown building"} currently has the most open complaints (${topBuilding._count.id} open). Total overdue across campus: ${overdueCount}.`
          : "No open building-level complaints are recorded yet.";
      } else if (q.includes("overdue") || q.includes("sla") || q.includes("late")) {
        answer = `There are currently ${overdueCount} overdue ticket(s) past their SLA resolution deadline out of ${openTickets} active ticket(s).`;
      } else if (q.includes("common") || q.includes("category") || q.includes("issue")) {
        answer = topCategory
          ? `The most common maintenance issue is "${cMap.get(topCategory.categoryId) ?? "Unknown"}" with ${topCategory._count.id} recorded ticket(s).`
          : "No complaint category data exists yet.";
      } else if (q.includes("department") || q.includes("workload")) {
        answer = topDept
          ? `${dMap.get(topDept.departmentId ?? "") ?? "Unassigned"} has the highest active workload with ${topDept._count.id} open ticket(s).`
          : "No department workload data exists yet.";
      }

      return sendSuccess(res, "Assistant response generated from live organization aggregates.", {
        answer,
        metrics: {
          openTickets,
          overdueCount,
          topBuildings: byBuilding.map((b) => ({
            building: bMap.get(b.buildingId ?? "") ?? "Unassigned",
            count: b._count.id,
          })),
          topCategories: byCategory.map((c) => ({
            category: cMap.get(c.categoryId) ?? "Unknown",
            count: c._count.id,
          })),
          topDepartments: byDept.map((d) => ({
            department: dMap.get(d.departmentId ?? "") ?? "Unassigned",
            count: d._count.id,
          })),
        },
        source: "database-grounded",
      });
    } catch (err) {
      return next(err);
    }
  },
);
