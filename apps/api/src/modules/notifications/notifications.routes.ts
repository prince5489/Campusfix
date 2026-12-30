import { Router } from "express";
import { prisma } from "../../config/prisma.js";
import { sendSuccess } from "../../config/errors.js";
import { requireAuth } from "../../middleware/auth.js";
import { registerSseClient } from "./sse.js";

export const notificationsRouter = Router();

notificationsRouter.get("/", requireAuth, async (req, res, next) => {
  try {
    const items = await prisma.notification.findMany({
      where: { organizationId: req.auth!.organizationId, userId: req.auth!.userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const unreadCount = await prisma.notification.count({
      where: { organizationId: req.auth!.organizationId, userId: req.auth!.userId, readAt: null },
    });
    return sendSuccess(res, "Notifications loaded.", { unreadCount, items });
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.patch("/read-all", requireAuth, async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { organizationId: req.auth!.organizationId, userId: req.auth!.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return sendSuccess(res, "All notifications marked as read.", { updated: true });
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.patch("/:id/read", requireAuth, async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: {
        id: String(req.params.id),
        organizationId: req.auth!.organizationId,
        userId: req.auth!.userId,
      },
      data: { readAt: new Date() },
    });
    return sendSuccess(res, "Notification marked as read.", { updated: true });
  } catch (err) {
    return next(err);
  }
});

// Server-Sent Events stream with keep-alive heartbeats
notificationsRouter.get("/stream", requireAuth, (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const unregister = registerSseClient({
    userId: req.auth!.userId,
    organizationId: req.auth!.organizationId,
    isPlatformAdmin: req.auth!.isPlatformAdmin,
    res,
  });

  const heartbeat = setInterval(() => {
    try {
      res.write(": heartbeat\n\n");
    } catch {
      clearInterval(heartbeat);
      unregister();
    }
  }, 25000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unregister();
  });
});
