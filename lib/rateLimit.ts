import "server-only";

import type { NextRequest } from "next/server";

/**
 * Small fixed-window rate limiter kept in memory.
 *
 * This is best-effort: on serverless each instance has its own memory, so
 * the real limit is per instance. Pair it with a shared limit (the
 * per-organization DB check in the chat route) or move to Redis/Upstash
 * when traffic grows.
 */
export function createRateLimiter({
  limit,
  windowMs,
}: {
  limit: number;
  windowMs: number;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return function check(key: string): { ok: boolean; retryAfterSec: number } {
    const now = Date.now();

    // Drop expired entries so the map can't grow forever.
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }

    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return { ok: true, retryAfterSec: 0 };
    }

    entry.count += 1;
    if (entry.count > limit) {
      return {
        ok: false,
        retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
      };
    }
    return { ok: true, retryAfterSec: 0 };
  };
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}
