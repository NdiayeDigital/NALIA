import { sql } from "drizzle-orm";
import { getDb, safeDbErrorCode } from "../db";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
let persistentTableMissingLogged = false;

/**
 * Simple sliding-window in-memory rate limiter for single-instance protection.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now(),
): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  // Periodic pruning to avoid unbounded memory growth
  if (buckets.size > 5_000) {
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000),
      ),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Persistent rate limiter backed by PostgreSQL/Supabase (`rate_limit_buckets`)
 * so all serverless Vercel instances share the same brute-force counter.
 * Falls back safely to in-memory limiting if DATABASE_URL is absent or before
 * migration 0010 is executed.
 */
export async function checkRateLimitPersistent(
  key: string,
  maxRequests: number,
  windowMs: number,
  now = Date.now(),
): Promise<{
  allowed: boolean;
  retryAfterSeconds: number;
}> {
  const safeKey = key.slice(0, 191);
  const db = await getDb();
  if (!db) {
    return checkRateLimit(safeKey, maxRequests, windowMs, now);
  }

  const nowDate = new Date(now);
  const nextResetDate = new Date(now + windowMs);

  try {
    const result = await db.execute<{ count: number; resetAt: string | Date }>(sql`
      INSERT INTO public.rate_limit_buckets ("key", "count", "resetAt")
      VALUES (${safeKey}, 1, ${nextResetDate.toISOString()}::timestamptz)
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN public.rate_limit_buckets."resetAt" <= ${nowDate.toISOString()}::timestamptz THEN 1
          ELSE public.rate_limit_buckets."count" + 1
        END,
        "resetAt" = CASE
          WHEN public.rate_limit_buckets."resetAt" <= ${nowDate.toISOString()}::timestamptz THEN ${nextResetDate.toISOString()}::timestamptz
          ELSE public.rate_limit_buckets."resetAt"
        END
      RETURNING "count", "resetAt"
    `);

    // Handle both postgres-js array result and node-postgres { rows }
    const rows = Array.isArray(result)
      ? result
      : (result as { rows?: Array<{ count: number; resetAt: string | Date }> }).rows ?? [];
    const row = rows[0];
    if (!row) {
      return checkRateLimit(safeKey, maxRequests, windowMs, now);
    }

    const currentCount = Number(row.count);
    const resetMs = new Date(row.resetAt).getTime();
    if (currentCount > maxRequests) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((resetMs - now) / 1000)),
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  } catch (error) {
    const code = safeDbErrorCode(error);
    if (code === "42P01" && !persistentTableMissingLogged) {
      persistentTableMissingLogged = true;
      console.warn(
        "[RateLimit] Table rate_limit_buckets absente (exécutez supabase/migrations/0010_security_rate_limits_and_webhooks.sql). Repli mémoire actif.",
      );
    }
    return checkRateLimit(safeKey, maxRequests, windowMs, now);
  }
}

export function resetRateLimitsForTest() {
  buckets.clear();
}
