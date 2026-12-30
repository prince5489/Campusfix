import { Redis } from "ioredis";
import { env } from "./env.js";
import { logger } from "./logger.js";

let redisClient: Redis | null = null;
let redisAvailable = false;

export function getRedisConnection(): Redis | null {
  if (!env.REDIS_URL) return null;
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 500, 2000)),
    });
    redisClient.on("ready", () => {
      redisAvailable = true;
      logger.info("Redis connection ready");
    });
    redisClient.on("error", (err) => {
      redisAvailable = false;
      logger.warn("Redis unavailable; falling back to in-process mode", { error: err.message });
    });
    redisClient.connect().catch(() => {
      redisAvailable = false;
    });
  }
  return redisClient;
}

export function isRedisAvailable(): boolean {
  return redisAvailable && redisClient !== null;
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit().catch(() => {});
    redisClient = null;
    redisAvailable = false;
  }
}
