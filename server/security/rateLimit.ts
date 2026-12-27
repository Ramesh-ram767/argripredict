import type { Request, Response, NextFunction } from "express";

interface BucketEntry {
  timestamps: number[];
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyGenerator?: (req: Request) => string;
  message?: string;
}

/**
 * Lightweight bounded sliding-window rate limiter (zero external dependencies).
 * Includes periodic eviction to stay safe inside Render 512 MB RAM containers.
 */
export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, max } = options;
  const message =
    options.message || "Too many requests. Please try again later.";
  const keyGenerator =
    options.keyGenerator ||
    ((req: Request) => {
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      return `${ip}`;
    });

  const buckets = new Map<string, BucketEntry>();
  const MAX_BUCKETS = 10_000;

  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, entry] of buckets.entries()) {
      entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
      if (entry.timestamps.length === 0) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs, 60_000));
  timer.unref?.();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = keyGenerator(req);

    if (buckets.size >= MAX_BUCKETS && !buckets.has(key)) {
      const firstKey = buckets.keys().next().value;
      if (firstKey !== undefined) buckets.delete(firstKey);
    }

    let entry = buckets.get(key);
    if (!entry) {
      entry = { timestamps: [] };
      buckets.set(key, entry);
    }

    entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
    if (entry.timestamps.length >= max) {
      const oldest = entry.timestamps[0];
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldest + windowMs - now) / 1000),
      );
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({ error: message, retryAfterSec });
    }

    entry.timestamps.push(now);
    return next();
  };
}
