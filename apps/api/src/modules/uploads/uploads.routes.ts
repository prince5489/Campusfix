import multer from "multer";
import { Router } from "express";
import { AttachmentKind } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { AppError, sendSuccess } from "../../config/errors.js";
import { requireAuth, requireOrgContext } from "../../middleware/auth.js";
import { deleteStoredFile, readStoredFile, storeFile, validateUploadFile } from "./storage.service.js";

export const uploadsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function canAccessTicketForUpload(
  auth: NonNullable<Express.Request["auth"]>,
  ticket: { organizationId: string; reporterId: string; assignments: Array<{ technicianId: string; isActive: boolean }> }
): boolean {
  if (auth.isPlatformAdmin) return true;
  if (ticket.organizationId !== auth.organizationId) return false;
  if (auth.role === "FACILITY_MANAGER" || auth.role === "ORG_ADMIN") return true;
  if (auth.role === "STUDENT") return ticket.reporterId === auth.userId;
  if (auth.role === "TECHNICIAN") {
    return ticket.assignments.some((a) => a.isActive && a.technicianId === auth.userId);
  }
  return false;
}

uploadsRouter.post(
  "/",
  requireAuth,
  requireOrgContext,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const file = req.file;
      if (!file) throw new AppError("FILE_REQUIRED", "Upload a file in the 'file' field.", 400);

      const ticketId = String(req.body?.ticketId ?? "").trim();
      if (!ticketId) throw new AppError("TICKET_ID_REQUIRED", "ticketId is required.", 400);

      const ticket = await prisma.ticket.findUnique({
        where: { id: ticketId },
        include: { assignments: { where: { isActive: true }, select: { technicianId: true, isActive: true } } },
      });
      if (!ticket || !canAccessTicketForUpload(req.auth!, ticket)) {
        throw new AppError("FORBIDDEN", "Not authorized to upload attachments to this ticket.", 403);
      }

      validateUploadFile(file);

      const rawKind = String(req.body?.kind ?? "COMPLAINT_PHOTO");
      const kind = Object.values(AttachmentKind).includes(rawKind as AttachmentKind)
        ? (rawKind as AttachmentKind)
        : AttachmentKind.COMPLAINT_PHOTO;

      if(req.auth!.role==="STUDENT" && kind!==AttachmentKind.COMPLAINT_PHOTO && kind!==AttachmentKind.OTHER)
        throw new AppError("FORBIDDEN","Only staff can add repair evidence.",403);
      const storageKey = await storeFile(file.buffer, file.mimetype, file.originalname);
      const record = await prisma.ticketAttachment.create({
        data: {
          ticketId: ticket.id,
          uploadedById: req.auth!.userId,
          kind,
          storageKey,
          originalName: file.originalname.slice(0, 180),
          mimeType: file.mimetype,
          sizeBytes: file.size,
        },
      }).catch(async(error)=>{
        await deleteStoredFile(storageKey);
        throw error;
      });

      return sendSuccess(res, "Attachment uploaded securely.", record, 201);
    } catch (err) {
      return next(err);
    }
  }
);

uploadsRouter.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const attachment = await prisma.ticketAttachment.findUnique({
      where: { id: String(req.params.id) },
      include: {
        ticket: {
          include: { assignments: { where: { isActive: true }, select: { technicianId: true, isActive: true } } },
        },
      },
    });
    if (!attachment) throw new AppError("NOT_FOUND", "Attachment not found.", 404);
    if (!canAccessTicketForUpload(req.auth!, attachment.ticket)) {
      throw new AppError("FORBIDDEN", "Not authorized to download this attachment.", 403);
    }

    const buffer = await readStoredFile(attachment.storageKey);
    res.setHeader("Content-Type", attachment.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    // Encode Unicode names and strip control characters before sending headers.
    const name = Buffer.from(attachment.originalName).toString("utf8").replace(/[\x00-\x1f\x7f]/g, "_");
    const encoded = encodeURIComponent(name).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16));
    res.setHeader("Content-Disposition", "inline; filename*=UTF-8''" + encoded);
    return res.send(buffer);
  } catch (err) {
    return next(err);
  }
});
