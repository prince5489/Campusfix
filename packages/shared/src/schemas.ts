import { z } from "zod";
import {
  ASSET_STATUSES,
  ORG_STATUSES,
  ROLE_KEYS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from "./enums.js";

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.").max(180);

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128, "Password must be at most 128 characters.")
  .regex(/[A-Za-z]/, "Password must include at least one letter.")
  .regex(/\d/, "Password must include at least one number.");

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(120),
  email: emailSchema,
  password: passwordSchema,
  phone: z.string().trim().max(24).optional(),
  organizationCode: z.string().trim().min(3).max(40).optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required.").max(128),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(10).max(256),
  password: passwordSchema,
});

export const joinOrganizationSchema = z.object({
  code: z.string().trim().min(3, "Enter a valid organization or invite code.").max(64),
});

export const createOrganizationSchema = z.object({
  placeType: z.enum(["PG","HOSTEL","INSTITUTE","SHARED_HOUSING","OTHER"]).default("INSTITUTE"),
  name: z.string().trim().min(2).max(160),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, "Slug may only contain lowercase letters, numbers, and hyphens.")
    .min(2)
    .max(80),
  city: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  contactEmail: emailSchema.optional(),
});

export const updateOrganizationStatusSchema = z.object({
  status: z.enum(ORG_STATUSES),
  reason: z.string().trim().max(500).optional(),
});

export const createInvitationSchema = z.object({
  email: emailSchema.optional(),
  roleKey: z.enum(ROLE_KEYS).exclude(["SUPER_ADMIN"]).default("STUDENT"),
  expiresInDays: z.number().int().min(1).max(90).default(14),
});

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().toUpperCase().min(2).max(24),
  description: z.string().trim().max(500).optional(),
});

export const createBuildingSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().toUpperCase().min(1).max(24),
  buildingType: z.string().trim().min(2).max(60).default("ACADEMIC"),
});

export const createFloorSchema = z.object({
  buildingId: z.string().trim().min(1),
  label: z.string().trim().min(1).max(60),
  floorNumber: z.number().int().min(-5).max(150),
});

export const createRoomSchema = z.object({
  floorId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().toUpperCase().min(1).max(40),
  roomType: z.string().trim().min(2).max(60).default("CLASSROOM"),
});

export const createAssetSchema = z.object({
  assetCode: z.string().trim().toUpperCase().min(2).max(50),
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().min(2).max(80),
  buildingId: z.string().trim().min(1).optional(),
  roomId: z.string().trim().min(1).optional(),
  status: z.enum(ASSET_STATUSES).default("OPERATIONAL"),
  installedAt: z.string().datetime().optional().or(z.literal("")),
  warrantyExpiresAt: z.string().datetime().optional().or(z.literal("")),
  notes: z.string().trim().max(1000).optional(),
});

export const createMaintenanceScheduleSchema = z.object({
  title: z.string().trim().min(2).max(140),
  intervalDays: z.number().int().min(1).max(730),
  departmentId: z.string().trim().min(1).optional(),
  categoryId: z.string().trim().min(1).optional(),
  nextDueAt: z.string().datetime(),
});

export const createTicketSchema = z.object({
  title: z.string().trim().min(4, "Title must be at least 4 characters.").max(160),
  description: z.string().trim().min(10, "Describe the issue (at least 10 characters).").max(3000),
  categoryId: z.string().trim().min(1, "Select a category."),
  priority: z.enum(TICKET_PRIORITIES).default("MEDIUM"),
  buildingId: z.string().trim().min(1).optional(),
  floorId: z.string().trim().min(1).optional(),
  roomId: z.string().trim().min(1).optional(),
  assetId: z.string().trim().min(1).optional(),
  locationNote: z.string().trim().max(240).optional(),
  qrToken: z.string().trim().max(512).optional(),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  sourceChannel: z.enum(["WEB", "QR", "VOICE", "OFFLINE_SYNC", "PM_SCHEDULE"]).default("WEB"),
  languageHint: z.enum(["en", "hi", "mixed"]).optional(),
});

export const assignTicketSchema = z.object({
  technicianId: z.string().trim().min(1, "Technician is required."),
  departmentId: z.string().trim().min(1).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  note: z.string().trim().max(500).optional(),
});

export const reasonActionSchema = z.object({
  reason: z.string().trim().min(3, "Provide a clear reason.").max(1000),
});

export const submitResolutionSchema = z.object({
  resolutionSummary: z.string().trim().min(5, "Summarize the repair performed.").max(2000),
  materialsUsed: z.string().trim().max(1000).optional(),
  attachmentIds: z.array(z.string().trim().min(1)).max(10).default([]),
});

export const verifyResolutionSchema = z.object({
  approved: z.boolean(),
  reason: z.string().trim().max(1000).optional(),
});

export const createCommentSchema = z.object({
  body: z.string().trim().min(1, "Comment cannot be empty.").max(2000),
  isInternal: z.boolean().default(false),
});

export const submitFeedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comments: z.string().trim().max(1500).optional(),
  issueFixed: z.boolean(),
  wouldReportAgain: z.boolean(),
});

export const createSlaPolicySchema = z.object({
  categoryId: z.string().trim().min(1).optional(),
  priority: z.enum(TICKET_PRIORITIES),
  acknowledgementMinutes: z.number().int().min(5).max(10080),
  resolutionMinutes: z.number().int().min(15).max(43200),
  workingHoursOnly: z.boolean().default(false),
  workdayStartHour: z.number().int().min(0).max(23).default(8),
  workdayEndHour: z.number().int().min(1).max(24).default(20),
});

export const aiTextSchema = z.object({
  text: z.string().trim().min(4, "Provide complaint text.").max(4000),
  language: z.enum(["en", "hi", "auto"]).default("auto"),
});

export const aiSimilarSchema = z.object({
  text: z.string().trim().min(4).max(3000),
  buildingId: z.string().trim().min(1).optional(),
  categoryId: z.string().trim().min(1).optional(),
});

export const aiAssistantSchema = z.object({
  question: z.string().trim().min(3).max(1000),
});

export const ticketFilterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(15),
  search: z.string().trim().max(120).optional(),
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  categoryId: z.string().trim().max(64).optional(),
  buildingId: z.string().trim().max(64).optional(),
  departmentId: z.string().trim().max(64).optional(),
  overdueOnly: z.coerce.boolean().optional(),
  sortBy: z.enum(["createdAt", "updatedAt", "priority", "resolutionDueAt"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export type ApiResponse<T> =
  | { success: true; message: string; data: T }
  | { success: false; error: { code: string; message: string; details?: unknown } };
