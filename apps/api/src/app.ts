import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";
import { isRedisAvailable } from "./config/redis.js";
import { errorHandler } from "./middleware/error-handler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { locationsRouter } from "./modules/locations/locations.routes.js";
import { assetsRouter } from "./modules/assets/assets.routes.js";
import { ticketsRouter } from "./modules/tickets/tickets.routes.js";
import { uploadsRouter } from "./modules/uploads/uploads.routes.js";
import { incidentsRouter } from "./modules/incidents/incidents.routes.js";
import { slaRouter } from "./modules/sla/sla.routes.js";
import { aiRouter } from "./modules/ai/ai.routes.js";
import { analyticsRouter } from "./modules/analytics/analytics.routes.js";
import { notificationsRouter } from "./modules/notifications/notifications.routes.js";
import { adminRouter } from "./modules/admin/admin.routes.js";
import { openApiSpec } from "./docs/openapi.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(",").map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "2mb" }));

  const api = express.Router();

  api.get("/health", async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        success: true,
        message: "CampusFix API healthy",
        data: {
          status: "ok",
          database: "connected",
          redis: isRedisAvailable() ? "connected" : "fallback-in-process",
          aiMode: env.GEMINI_API_KEY ? "gemini" : env.OLLAMA_URL ? "ollama" : "rule-based-fallback",
          emailMode: env.EMAIL_MODE,
          voiceMode: env.WHISPER_BIN && env.WHISPER_MODEL ? "whisper" : "browser",
          storageMode: env.STORAGE_MODE,
        },
      });
    } catch {
      res.status(503).json({
        success: false,
        error: { code: "DATABASE_UNAVAILABLE", message: "Database unreachable." },
      });
    }
  });

  api.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));
  api.get("/openapi.json", (_req, res) => res.json(openApiSpec));

  api.use("/auth", authRouter);
  api.use("/", locationsRouter);
  api.use("/assets", assetsRouter);
  api.use("/tickets", ticketsRouter);
  api.use("/uploads", uploadsRouter);
  api.use("/incident-groups", incidentsRouter);
  api.use("/", slaRouter);
  api.use("/ai", aiRouter);
  api.use("/", analyticsRouter);
  api.use("/notifications", notificationsRouter);
  api.use("/events", notificationsRouter);
  api.use("/", adminRouter);

  app.use("/api/v1", api);
  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: "ROUTE_NOT_FOUND", message: "API route not found." },
    });
  });

  app.use(errorHandler);
  return app;
}
