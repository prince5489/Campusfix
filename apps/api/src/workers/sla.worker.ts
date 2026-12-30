import { Queue, Worker } from "bullmq";
import { getRedisConnection, isRedisAvailable } from "../config/redis.js";
import { prisma } from "../config/prisma.js";
import { logger } from "../config/logger.js";
import { notifyUsers } from "../modules/notifications/notification.service.js";

const QUEUE_NAME = "campusfix-sla";

let slaQueue: Queue | null = null;
let slaWorker: Worker | null = null;

export async function scheduleSlaCheckJob(params: {
  ticketId: string;
  scheduledFor: Date;
  idempotencyKey: string;
}): Promise<void> {
  const connection = getRedisConnection();
  if (!connection || !isRedisAvailable()) {
    // Job row is already persisted in PostgreSQL `SlaJob` table for sweep fallback
    return;
  }

  try {
    if (!slaQueue) {
      slaQueue = new Queue(QUEUE_NAME, { connection });
    }
    const delay = Math.max(0, params.scheduledFor.getTime() - Date.now());
    await slaQueue.add(
      "check-sla-breach",
      { ticketId: params.ticketId, idempotencyKey: params.idempotencyKey },
      {
        jobId: params.idempotencyKey.replace(/:/g, "_"),
        delay,
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 200,
      },
    );
  } catch (err) {
    logger.warn("Failed to enqueue BullMQ SLA job (DB row retained)", {
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}

export async function processSlaBreachForTicket(ticketId: string, idempotencyKey: string) {
  const pending=await prisma.slaJob.findUnique({where:{idempotencyKey}});
  if(!pending||pending.ticketId!==ticketId||pending.status!=="SCHEDULED")return;
  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
  if (!ticket || ["RESOLVED", "CLOSED", "CANCELLED"].includes(ticket.status)) {
    await prisma.slaJob.updateMany({
      where: { idempotencyKey },
      data: { status: "CANCELLED", processedAt: new Date() },
    });
    return;
  }

  const existingEsc = await prisma.escalation.findUnique({ where: { idempotencyKey } });
  if (existingEsc) return;

  await prisma.$transaction([
    prisma.escalation.create({
      data: {
        ticketId: ticket.id,
        level: 1,
        reason: `SLA resolution deadline breached (${ticket.resolutionDueAt?.toISOString() ?? "N/A"}).`,
        idempotencyKey,
      },
    }),
    prisma.ticket.update({ where: { id: ticket.id }, data: { isEscalated: true } }),
    prisma.slaJob.updateMany({
      where: { idempotencyKey },
      data: { status: "PROCESSED", processedAt: new Date(), attempts: { increment: 1 } },
    }),
  ]);

  const managers = await prisma.organizationMembership.findMany({
    where: {
      organizationId: ticket.organizationId,
      isActive: true,
      role: { key: { in: ["FACILITY_MANAGER", "ORG_ADMIN"] } },
    },
    select: { userId: true },
  });

  await notifyUsers({
    userIds: managers.map((m) => m.userId),
    organizationId: ticket.organizationId,
    ticketId: ticket.id,
    eventType: "SLA_BREACHED",
    title: `SLA Breached: ${ticket.ticketNumber}`,
    body: `Ticket "${ticket.title}" has exceeded its resolution deadline and was escalated.`,
    sendEmail: true,
  });
}

export function startSlaWorker(): void {
  const connection = getRedisConnection();
  if (!connection) return;
  if (slaWorker) return;

  connection.on("ready", async () => {
    try {
      const pending = await prisma.slaJob.findMany({
        where: { status: "SCHEDULED", jobType: "RES_BREACH" },
      });
      for (const job of pending) await scheduleSlaCheckJob(job);
    } catch {
      logger.warn("Could not restore pending SLA jobs");
    }
  });
  try {
    slaWorker = new Worker(
      QUEUE_NAME,
      async (job) => {
        const data = job.data as { ticketId: string; idempotencyKey: string };
        await processSlaBreachForTicket(data.ticketId, data.idempotencyKey);
      },
      { connection },
    );
    slaWorker.on("error", (err) => logger.warn("Queue worker error", { error: err.message }));
    slaWorker.on("failed", (job, err) => {
      logger.error("SLA BullMQ job failed", { jobId: job?.id, error: err.message });
    });
  } catch (err) {
    logger.warn("Could not start BullMQ worker", {
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}

export async function cancelTicketJobs(ticketId: string, keys:string[] = []) {
  const connection = getRedisConnection();
  if (!connection || !isRedisAvailable()) return;
  slaQueue ??= new Queue(QUEUE_NAME, { connection });
  for(const key of new Set(["sla:"+ticketId+":RES_BREACH",...keys]))await slaQueue.remove(key.replace(/:/g,"_"));
}
