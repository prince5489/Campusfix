import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { prisma } from "./config/prisma.js";
import { closeRedis, getRedisConnection } from "./config/redis.js";
import { startSlaWorker } from "./workers/sla.worker.js";

const app = createApp();
getRedisConnection();
startSlaWorker();

const server = app.listen(env.API_PORT, env.API_HOST ?? "::", () => {
  logger.info(`CampusFix API listening on http://localhost:${env.API_PORT}/api/v1`);
});

async function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await closeRedis();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
