import type { TicketStatus } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { logger } from "../../config/logger.js";
import { notifyUsers } from "../notifications/notification.service.js";

export const busyStatuses: TicketStatus[] = [
  "ASSIGNED",
  "ACKNOWLEDGED",
  "IN_PROGRESS",
  "ON_HOLD",
  "REOPENED",
  "RESOLUTION_PENDING",
];

// Serialize dispatch for a place. New reports and availability changes may arrive together.
export async function dispatchOpenTickets(organizationId: string, actorId: string) {
  const assigned = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id"=${organizationId} FOR UPDATE`;
    const candidates = await tx.organizationMembership.findMany({
      where: {
        organizationId,
        isActive: true,
        organization: { status: "ACTIVE" },
        role: { key: "TECHNICIAN" },
        specialtyId: { not: null },
        availableUntil: { gt: new Date() },
        user: {
          status: "ACTIVE",
          assignedTickets: { none: { isActive: true, ticket: { status: { in: busyStatuses } } } },
        },
      },
      select: { id: true, userId: true, specialtyId: true, user: { select: { fullName: true } } },
      orderBy: [{ availableUntil: "asc" }, { id: "asc" }],
    });
    const matches = [];
    for (const tech of candidates) {
      const ticket = await tx.ticket.findFirst({
        where: {
          organizationId,
          categoryId: tech.specialtyId!,
          status: "OPEN",
          assignments: {
            none: { OR: [{ isActive: true }, { technicianId: tech.userId, rejectedAt: { not: null } }] },
          },
        },
        orderBy: [{ priority: "desc" }, { createdAt: "asc" }, { id: "asc" }],
      });
      if (!ticket) continue;
      const claimed = await tx.ticket.updateMany({
        where: { id: ticket.id, status: "OPEN", updatedAt: ticket.updatedAt },
        data: { status: "ASSIGNED" },
      });
      if (!claimed.count) continue;
      await tx.ticketAssignment.create({ data: { ticketId: ticket.id, technicianId: tech.userId } });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: ticket.id,
          fromStatus: "OPEN",
          toStatus: "ASSIGNED",
          changedById: actorId,
          reason: "Automatically assigned to " + tech.user.fullName,
          metadata: { automatic: true },
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          action: "TICKET_AUTO_ASSIGNED",
          entityType: "Ticket",
          entityId: ticket.id,
          details: { technicianId: tech.userId },
        },
      });
      matches.push({ ticket, tech });
    }
    return matches;
  });
  for (const { ticket, tech } of assigned) {
    await notifyUsers({
      organizationId,
      userIds: [ticket.reporterId, tech.userId],
      ticketId: ticket.id,
      eventType: "TICKET_ASSIGNED",
      title: "Ticket " + ticket.ticketNumber + " Assigned",
      body: ticket.title + " assigned to " + tech.user.fullName + ".",
      sendEmail: true,
    }).catch(() => logger.warn("Auto-assignment notification failed", { ticketId: ticket.id }));
  }
  return assigned;
}

// Dispatch is triggered after the primary write. Never tell a student their saved report failed.
export async function tryDispatch(organizationId: string, actorId: string) {
  return dispatchOpenTickets(organizationId, actorId).catch((error) => {
    logger.error("Specialist assignment failed", {
      organizationId,
      error: error instanceof Error ? error.message : "Unknown",
    });
    return [];
  });
}
