import type { Request, Response, NextFunction } from "express";
import { getRedisConnection, isRedisAvailable } from "../config/redis.js";
import { AppError } from "../config/errors.js";

const memoryBuckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Rate limiter backed by Redis when connected, with bounded in-memory fallback
 * for local single-process development without Redis.
 */
export function rateLimit(options: { prefix: string; limit: number; windowSeconds: number }) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const ip =
      (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ??
      req.ip ??
      "unknown";
    const key = `rl:${options.prefix}:${ip}`;

    try {
      const redis = getRedisConnection();
      if (redis && isRedisAvailable()) {
        const count = await redis.incr(key);
        if (count === 1) {
          await redis.expire(key, options.windowSeconds);
        }
        if (count > options.limit) {
          return next(
            new AppError(
              "RATE_LIMIT_EXCEEDED",
              "Too many requests. Please wait and try again.",
              429
            )
          );
        }
        return next();
      }
    } catch {
      // Fallback below
    }

    const now = Date.now();
    const existing = memoryBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      memoryBuckets.set(key, { count: 1, resetAt: now + options.windowSeconds * 1000 });
      return next();
    }
    existing.count += 1;
    if (existing.count > options.limit) {
      return next(
        new AppError("RATE_LIMIT_EXCEEDED", "Too many requests. Please wait and try again.", 429)
      );
    }
    return next();
  };
}
