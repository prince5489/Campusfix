import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AppError } from "../config/errors.js";
import { logger } from "../config/logger.js";

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  // Never log parser messages, which can include parts of the request body.
  if (err instanceof Error && "type" in err) {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_JSON", message: "Send a valid JSON object or array." },
      });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({
        success: false,
        error: { code: "BODY_TOO_LARGE", message: "Request body exceeds the size limit." },
      });
    }
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: err.issues[0]?.message ?? "Invalid request payload.",
        details: err.flatten().fieldErrors,
      },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return res.status(409).json({
        success: false,
        error: { code: "CONFLICT", message: "A record with that unique value already exists." },
      });
    }
    if (err.code === "P2025") {
      return res.status(404).json({
        success: false,
        error: { code: "NOT_FOUND", message: "Requested resource was not found." },
      });
    }
    logger.error("Prisma known error", { path: req.path, code: err.code });
    return res.status(500).json({
      success: false,
      error: { code: "DATABASE_ERROR", message: "A database error occurred." },
    });
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    logger.error("Prisma initialization error", { path: req.path, code: err.errorCode });
    return res.status(503).json({
      success: false,
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database connection is not configured or unreachable.",
      },
    });
  }

  logger.error("Unhandled API error", {
    path: req.path,
    method: req.method,
    errorName: err instanceof Error ? err.name : "Unknown",
    errorMessage: err instanceof Error ? err.message : String(err),
  });
  return res.status(500).json({
    success: false,
    error: { code: "INTERNAL_ERROR", message: "An unexpected server error occurred." },
  });
}
