import type { RoleKey, TicketStatus } from "./enums.js";

export interface TransitionRule {
  to: TicketStatus;
  allowedRoles: readonly RoleKey[];
  requiresReason?: boolean;
}

export const TICKET_TRANSITIONS: Record<TicketStatus, readonly TransitionRule[]> = {
  OPEN: [
    { to: "ASSIGNED", allowedRoles: ["FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"] },
    {
      to: "CANCELLED",
      allowedRoles: ["STUDENT", "FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"],
      requiresReason: true,
    },
  ],
  ASSIGNED: [
    { to: "ACKNOWLEDGED", allowedRoles: ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"] },
    {
      to: "OPEN",
      allowedRoles: ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"],
      requiresReason: true,
    },
    { to: "ASSIGNED", allowedRoles: ["FACILITY_MANAGER", "ORG_ADMIN"] },
    {
      to: "CANCELLED",
      allowedRoles: ["FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"],
      requiresReason: true,
    },
  ],
  ACKNOWLEDGED: [
    { to: "IN_PROGRESS", allowedRoles: ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"] },
    {
      to: "ON_HOLD",
      allowedRoles: ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"],
      requiresReason: true,
    },
    {
      to: "OPEN",
      allowedRoles: ["FACILITY_MANAGER", "ORG_ADMIN"],
      requiresReason: true,
    },
  ],
  IN_PROGRESS: [
    {
      to: "ON_HOLD",
      allowedRoles: ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"],
      requiresReason: true,
    },
    {
      to: "RESOLUTION_PENDING",
      allowedRoles: ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"],
    },
  ],
  ON_HOLD: [
    { to: "IN_PROGRESS", allowedRoles: ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"] },
    {
      to: "CANCELLED",
      allowedRoles: ["FACILITY_MANAGER", "ORG_ADMIN", "SUPER_ADMIN"],
      requiresReason: true,
    },
  ],
  RESOLUTION_PENDING: [
    { to: "RESOLVED", allowedRoles: ["STUDENT", "FACILITY_MANAGER", "ORG_ADMIN"] },
    {
      to: "REOPENED",
      allowedRoles: ["STUDENT", "FACILITY_MANAGER", "ORG_ADMIN"],
      requiresReason: true,
    },
  ],
  RESOLVED: [
    { to: "CLOSED", allowedRoles: ["STUDENT", "FACILITY_MANAGER", "ORG_ADMIN"] },
    {
      to: "REOPENED",
      allowedRoles: ["STUDENT", "FACILITY_MANAGER", "ORG_ADMIN"],
      requiresReason: true,
    },
  ],
  CLOSED: [
    {
      to: "REOPENED",
      allowedRoles: ["STUDENT", "FACILITY_MANAGER", "ORG_ADMIN"],
      requiresReason: true,
    },
  ],
  REOPENED: [
    { to: "ASSIGNED", allowedRoles: ["FACILITY_MANAGER", "ORG_ADMIN"] },
    { to: "IN_PROGRESS", allowedRoles: ["TECHNICIAN", "FACILITY_MANAGER", "ORG_ADMIN"] },
  ],
  CANCELLED: [],
};

export function validateTicketTransition(
  from: TicketStatus,
  to: TicketStatus,
  role: RoleKey,
  reason?: string
): { valid: true } | { valid: false; message: string } {
  const options = TICKET_TRANSITIONS[from] ?? [];
  const rule = options.find((r) => r.to === to);
  if (!rule) {
    return {
      valid: false,
      message: `Invalid status transition from ${from} to ${to}.`,
    };
  }
  if (!rule.allowedRoles.includes(role)) {
    return {
      valid: false,
      message: `Role ${role} is not permitted to move a ticket from ${from} to ${to}.`,
    };
  }
  if (rule.requiresReason && (!reason || reason.trim().length < 3)) {
    return {
      valid: false,
      message: `A clear reason (at least 3 characters) is required when transitioning from ${from} to ${to}.`,
    };
  }
  return { valid: true };
}
