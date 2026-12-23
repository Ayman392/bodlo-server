import type { Request, RequestHandler } from "express";
import { AppError } from "../utils/AppError.js";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  message?: string;
  maxEntries?: number;
  skip?: (req: Request) => boolean;
  keyGenerator?: (req: Request) => string;
}

function defaultKeyGenerator(req: Request): string {
  return req.ip || req.socket?.remoteAddress || "unknown";
}

export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const {
    windowMs,
    max,
    message = "Too many requests. Please try again later.",
    maxEntries = 10_000,
    skip,
    keyGenerator = defaultKeyGenerator,
  } = options;

  const store = new Map<string, RateLimitEntry>();
  let nextCleanupAt = Date.now() + windowMs;

  function pruneExpired(now: number): void {
    for (const [key, entry] of store) {
      if (now >= entry.resetAt) {
        store.delete(key);
      }
    }
    nextCleanupAt = now + windowMs;
  }

  return (req, res, next) => {
    if (req.method === "OPTIONS" || skip?.(req)) {
      next();
      return;
    }

    const now = Date.now();
    if (now >= nextCleanupAt || store.size >= maxEntries) {
      pruneExpired(now);
    }

    const key = keyGenerator(req);
    let entry = store.get(key);

    if (!entry || now >= entry.resetAt) {
      if (entry) {
        store.delete(key);
      } else if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      entry = { count: 1, resetAt: now + windowMs };
      store.set(key, entry);
    } else {
      entry.count += 1;
    }

    const remaining = Math.max(0, max - entry.count);
    const resetUnixSeconds = Math.ceil(entry.resetAt / 1000);

    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(resetUnixSeconds));

    if (entry.count > max) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((entry.resetAt - now) / 1000)
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      next(new AppError(429, message));
      return;
    }

    next();
  };
}

export const globalApiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: "Too many requests. Please slow down and try again shortly.",
  skip: (req) => req.path === "/health",
});

export const aiChatLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message:
    "Too many messages sent to Bodlo Assistant. Please wait a minute and try again.",
});
