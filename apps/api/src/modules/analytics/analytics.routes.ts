import { Router } from "express";
import { prisma } from "../../config/prisma.js";
import { sendSuccess } from "../../config/errors.js";
import { requireAuth, requireOrgContext, requireRoles } from "../../middleware/auth.js";

export const analyticsRouter = Router();

// Strictly aggregated, anonymized Public Accountability Dashboard (ZERO private data)
analyticsRouter.get("/public/analytics", async (_req, res, next) => {
  try {
    const [total, open, resolved, buildings, byBuilding, closedTickets] = await Promise.all([
      prisma.ticket.count(),
      prisma.ticket.count({ where: { status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } } }),
      prisma.ticket.count({ where: { status: { in: ["RESOLVED", "CLOSED"] } } }),
      prisma.building.findMany({ select: { id: true, buildingType: true } }),
      prisma.ticket.groupBy({ by: ["buildingId"], _count: { id: true } }),
      prisma.ticket.findMany({
        where: { resolvedAt: { not: null } },
        select: { createdAt: true, resolvedAt: true, resolutionDueAt: true },
        take: 500,
      }),
    ]);

    const labels:Record<string,string>={PG:"PG",HOSTEL:"Hostel",INSTITUTE:"Institute",ACADEMIC:"Institute",SHARED_HOUSING:"Shared housing"};
    const bMap = new Map(buildings.map((b) => [b.id, labels[b.buildingType] ?? "Other"]));
    const groups = new Map<string,number>();
    for(const b of byBuilding){
      const label=(b.buildingId && bMap.get(b.buildingId)) || "Other";
      groups.set(label,(groups.get(label)??0)+b._count.id);
    }
    const resHours = closedTickets
      .filter((t) => t.resolvedAt)
      .map((t) => (t.resolvedAt!.getTime() - t.createdAt.getTime()) / 3600000);
    const avgResolutionHours =
      resHours.length > 0
        ? Number((resHours.reduce((a, b) => a + b, 0) / resHours.length).toFixed(1))
        : 0;
    const withinSla = closedTickets.filter(
      (t) => t.resolvedAt && t.resolutionDueAt && t.resolvedAt <= t.resolutionDueAt
    ).length;
    const slaCompliancePct =
      closedTickets.length > 0 ? Math.round((withinSla / closedTickets.length) * 100) : 100;

    return sendSuccess(res, "Public aggregated analytics.", {
      totalComplaints: total,
      openComplaints: open,
      resolvedComplaints: resolved,
      avgResolutionHours,
      slaCompliancePct,
      buildingTrends: Array.from(groups,([building,count])=>({building,count}))
        .sort((a, b) => b.count - a.count),
    });
  } catch (err) {
    return next(err);
  }
});

analyticsRouter.get(
  "/analytics/overview",
  requireAuth,
  requireOrgContext,
  requireRoles("FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"),
  async (req, res, next) => {
    try {
      const orgId = req.auth!.organizationId!;
      const now = new Date();

      const [
        total,
        open,
        assigned,
        inProgress,
        overdue,
        resolved,
        reopened,
        closedTickets,
        categories,
        catCounts,
        buildings,
        bCounts,
        techAssignments,
      ] = await Promise.all([
        prisma.ticket.count({ where: { organizationId: orgId } }),
        prisma.ticket.count({ where: { organizationId: orgId, status: "OPEN" } }),
        prisma.ticket.count({ where: { organizationId: orgId, status: "ASSIGNED" } }),
        prisma.ticket.count({ where: { organizationId: orgId, status: "IN_PROGRESS" } }),
        prisma.ticket.count({
          where: {
            organizationId: orgId,
            status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] },
            resolutionDueAt: { lt: now },
          },
        }),
        prisma.ticket.count({
          where: { organizationId: orgId, status: { in: ["RESOLVED", "CLOSED"] } },
        }),
        prisma.ticket.count({ where: { organizationId: orgId, reopenCount: { gt: 0 } } }),
        prisma.ticket.findMany({
          where: { organizationId: orgId, resolvedAt: { not: null } },
          select: { createdAt: true, acknowledgedAt: true, resolvedAt: true, resolutionDueAt: true },
        }),
        prisma.ticketCategory.findMany({ where: { organizationId: orgId }, select: { id: true, name: true } }),
        prisma.ticket.groupBy({ by: ["categoryId"], where: { organizationId: orgId }, _count: { id: true } }),
        prisma.building.findMany({ where: { organizationId: orgId }, select: { id: true, name: true } }),
        prisma.ticket.groupBy({ by: ["buildingId"], where: { organizationId: orgId }, _count: { id: true } }),
        prisma.ticketAssignment.groupBy({
          by: ["technicianId"],
          where: { isActive: true, ticket: { organizationId: orgId } },
          _count: { id: true },
        }),
      ]);

      const cMap = new Map(categories.map((c) => [c.id, c.name]));
      const bMap = new Map(buildings.map((b) => [b.id, b.name]));
      const techUsers = await prisma.user.findMany({
        where: { id: { in: techAssignments.map((t) => t.technicianId) } },
        select: { id: true, fullName: true },
      });
      const uMap = new Map(techUsers.map((u) => [u.id, u.fullName]));

      const resHours = closedTickets
        .filter((t) => t.resolvedAt)
        .map((t) => (t.resolvedAt!.getTime() - t.createdAt.getTime()) / 3600000)
        .sort((a, b) => a - b);
      const medianResolutionHours =
        resHours.length > 0 ? Number(resHours[Math.floor(resHours.length / 2)]!.toFixed(1)) : 0;

      const ackMins = closedTickets
        .filter((t) => t.acknowledgedAt)
        .map((t) => (t.acknowledgedAt!.getTime() - t.createdAt.getTime()) / 60000);
      const avgAcknowledgementMinutes =
        ackMins.length > 0 ? Math.round(ackMins.reduce((a, b) => a + b, 0) / ackMins.length) : 0;

      const metSla = closedTickets.filter(
        (t) => t.resolvedAt && t.resolutionDueAt && t.resolvedAt <= t.resolutionDueAt
      ).length;
      const slaCompliancePct =
        closedTickets.length > 0 ? Math.round((metSla / closedTickets.length) * 100) : 100;

      return sendSuccess(res, "Analytics overview loaded.", {
        summary: {
          total,
          open,
          assigned,
          inProgress,
          overdue,
          resolved,
          reopened,
          avgAcknowledgementMinutes,
          medianResolutionHours,
          slaCompliancePct,
        },
        byCategory: catCounts.map((c) => ({
          name: cMap.get(c.categoryId) ?? "Unknown",
          count: c._count.id,
        })),
        byBuilding: bCounts.map((b) => ({
          name: bMap.get(b.buildingId ?? "") ?? "Unassigned",
          count: b._count.id,
        })),
        technicianWorkload: techAssignments.map((t) => ({
          technician: uMap.get(t.technicianId) ?? "Unknown",
          activeTickets: t._count.id,
        })),
      });
    } catch (err) {
      return next(err);
    }
  }
);
