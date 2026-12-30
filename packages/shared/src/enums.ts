export const ROLE_KEYS = [
  "STUDENT",
  "TECHNICIAN",
  "FACILITY_MANAGER",
  "ORG_ADMIN",
  "SUPER_ADMIN",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const ORG_STATUSES = ["PENDING_APPROVAL", "ACTIVE", "SUSPENDED"] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number];

export const USER_STATUSES = ["ACTIVE", "SUSPENDED", "PENDING_VERIFICATION"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const TICKET_STATUSES = [
  "OPEN",
  "ASSIGNED",
  "ACKNOWLEDGED",
  "IN_PROGRESS",
  "ON_HOLD",
  "RESOLUTION_PENDING",
  "RESOLVED",
  "CLOSED",
  "REOPENED",
  "CANCELLED",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const ASSET_STATUSES = [
  "OPERATIONAL",
  "UNDER_MAINTENANCE",
  "OUT_OF_SERVICE",
  "DECOMMISSIONED",
] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const DEFAULT_SLA_MINUTES: Record<
  TicketPriority,
  { acknowledgementMinutes: number; resolutionMinutes: number }
> = {
  CRITICAL: { acknowledgementMinutes: 15, resolutionMinutes: 240 },
  HIGH: { acknowledgementMinutes: 60, resolutionMinutes: 720 },
  MEDIUM: { acknowledgementMinutes: 240, resolutionMinutes: 1440 },
  LOW: { acknowledgementMinutes: 1440, resolutionMinutes: 4320 },
};

export const NOTIFICATION_EVENT_TYPES = [
  "TICKET_CREATED",
  "TICKET_ASSIGNED",
  "ASSIGNMENT_ACCEPTED",
  "ASSIGNMENT_REJECTED",
  "TICKET_STATUS_CHANGED",
  "COMMENT_ADDED",
  "SLA_APPROACHING",
  "SLA_BREACHED",
  "TICKET_ESCALATED",
  "RESOLUTION_SUBMITTED",
  "RESOLUTION_REJECTED",
  "TICKET_REOPENED",
  "TICKET_CLOSED",
  "PREVENTIVE_MAINTENANCE_DUE",
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];
