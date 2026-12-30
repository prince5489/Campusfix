import nodemailer from "nodemailer";
import type { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { logger } from "../../config/logger.js";
import { emitSseToUsers } from "./sse.js";

export function getEmailTransporter() {
  if (env.EMAIL_MODE !== "smtp" || !env.SMTP_HOST) {
    return null;
  }
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    requireTLS: env.SMTP_PORT !== 465 && !["localhost","127.0.0.1","::1"].includes(env.SMTP_HOST),
    connectionTimeout: 8000,
    socketTimeout: 15000,
  });
}

export async function notifyUsers(params: {
  userIds: string[];
  organizationId?: string | null;
  ticketId?: string | null;
  eventType: string;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
  sendEmail?: boolean;
}): Promise<void> {
  const uniqueIds = Array.from(new Set(params.userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const created = await Promise.all(
    uniqueIds.map((userId) =>
      prisma.notification.create({
        data: {
          userId,
          organizationId: params.organizationId ?? null,
          ticketId: params.ticketId ?? null,
          eventType: params.eventType,
          title: params.title,
          body: params.body,
          metadata: params.metadata as Prisma.InputJsonValue | undefined,
        },
      })
    )
  );

  for (const n of created) {
    emitSseToUsers([n.userId], {
      id: n.id,
      organizationId:n.organizationId,
      eventType: n.eventType,
      title: n.title,
      body: n.body,
      ticketId: n.ticketId,
      createdAt: n.createdAt.toISOString(),
    });
  }

  if (params.sendEmail) {
    const transporter = getEmailTransporter();
    if (!transporter) {
      logger.info("Notification email simulated (SMTP not configured)", {
        eventType: params.eventType,
        recipientCount: uniqueIds.length,
      });
      return;
    }

    const recipients = await prisma.user.findMany({
      where: { id: { in: uniqueIds } },
      select: { email: true },
    });

    for (const r of recipients) {
      try {
        await transporter.sendMail({
          from: env.SMTP_FROM,
          to: r.email,
          subject: `[CampusFix] ${params.title}`,
          text: params.body,
        });
      } catch (err) {
        logger.warn("Email delivery failed", {
          eventType: params.eventType,
          error: err instanceof Error ? err.message : "unknown",
        });
      }
    }
  }
}
