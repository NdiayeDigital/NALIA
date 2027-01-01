import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { InsertUser, users } from "../drizzle/schema";
import { ENV } from "./_core/env";

// Supabase/Postgres connection.
// In serverless environments, prefer Supabase's connection pooler URI.
function createDb(uri: string) {
  const isSupabaseHost = /(?:supabase\.co|pooler\.supabase\.com)/i.test(uri);
  const hasExplicitSsl = /[?&]sslmode=/i.test(uri);
  const client = postgres(uri, {
    prepare: false,
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
    ...(isSupabaseHost && !hasExplicitSsl ? { ssl: "require" as const } : {}),
  });
  return drizzle(client);
}

let _db: ReturnType<typeof createDb> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = createDb(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export function safeDbErrorCode(error: unknown): string {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === "object";
    depth++
  ) {
    const candidate = current as {
      code?: unknown;
      errno?: unknown;
      cause?: unknown;
    };
    if (
      typeof candidate.code === "string" &&
      /^[A-Z0-9_]{1,40}$/.test(candidate.code)
    ) {
      return candidate.code;
    }
    if (
      typeof candidate.errno === "number" &&
      Number.isInteger(candidate.errno)
    ) {
      return `ERRNO_${candidate.errno}`;
    }
    current = candidate.cause;
  }
  return "UNKNOWN";
}

export function describeDbQueryError(error: unknown, contextLabel: string): string {
  const code = safeDbErrorCode(error);
  if (code === "42P01" || code === "42703" || code === "42704" || code === "42883") {
    return `Schéma Supabase incomplet ou obsolète (${code}) pour ${contextLabel}. Exécutez supabase/migrations/0005_verify_and_repair_schema.sql dans Supabase SQL Editor.`;
  }
  if (code === "42501") {
    return `Droits PostgreSQL insuffisants (${code}) pour ${contextLabel}. Vérifiez que DATABASE_URL utilise le rôle propriétaire/service de Supabase.`;
  }
  if (code === "28P01" || code === "28000") {
    return `Authentification PostgreSQL refusée (${code}). Vérifiez le mot de passe dans DATABASE_URL sur Vercel.`;
  }
  if (code === "ENOTFOUND" || code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "CONNECT_TIMEOUT") {
    return `Connexion à Supabase impossible (${code}). Vérifiez DATABASE_URL (utilisez le Connection Pooler avec SSL sur Vercel).`;
  }
  return `Impossible de charger ${contextLabel} depuis la base de données (${code}).`;
}

function isDuplicateEntryError(error: unknown): boolean {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 4 && current && typeof current === "object";
    depth++
  ) {
    const candidate = current as {
      code?: unknown;
      errno?: unknown;
      cause?: unknown;
    };
    // Postgres unique violation
    if (candidate.code === "23505") return true;
    current = candidate.cause;
  }
  return false;
}

function buildUserWrite(user: InsertUser): {
  values: InsertUser;
  updateSet: Record<string, unknown>;
} {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const values: InsertUser = {
    openId: user.openId,
  };
  const updateSet: Record<string, unknown> = {};

  const textFields = ["name", "email", "loginMethod", "teamRole"] as const;
  type TextField = (typeof textFields)[number];

  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };

  textFields.forEach(assignNullable);

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (
    ENV.ownerEmail &&
    user.email &&
    user.email.toLowerCase() === ENV.ownerEmail.toLowerCase()
  ) {
    values.role = "admin";
    updateSet.role = "admin";
  }

  if (!values.lastSignedIn) {
    values.lastSignedIn = new Date();
  }

  if (Object.keys(updateSet).length === 0) {
    updateSet.lastSignedIn = new Date();
  }

  return { values, updateSet };
}

export async function upsertUser(user: InsertUser): Promise<void> {
  const { values, updateSet } = buildUserWrite(user);
  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  try {
    await db.insert(users).values(values).onConflictDoUpdate({
      target: users.openId,
      set: updateSet,
    });
  } catch (error) {
    console.error(
      `[Database] Failed to upsert user (${safeDbErrorCode(error)})`
    );
    throw error;
  }
}

// First-time JWT/Preview sync: insert only when absent so a concurrent OAuth or
// first sync on another instance is never overwritten.
export async function createUserIfAbsent(
  user: InsertUser
): Promise<{ inserted: boolean }> {
  const { values } = buildUserWrite(user);
  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }
  try {
    const rows = await db
      .insert(users)
      .values(values)
      .onConflictDoNothing({ target: users.openId })
      .returning({ id: users.id });
    return { inserted: rows.length > 0 };
  } catch (error) {
    if (isDuplicateEntryError(error)) {
      return { inserted: false };
    }
    console.error(
      `[Database] Failed to create user (${safeDbErrorCode(error)})`
    );
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// Conditional role update: called only when teamRole changes or 401 clears it,
// so unchanged refreshes never write DB or invalidate other instances' TTL.
// The existing unique openId bounds this update to at most one row.
export async function updateUserTeamRole(
  openId: string,
  expectedRole: string | null,
  teamRole: string | null,
  lastSignedIn: Date
): Promise<{ updated: boolean }> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db
    .update(users)
    .set({ teamRole, lastSignedIn })
    .where(
      and(
        eq(users.openId, openId),
        expectedRole === null
          ? isNull(users.teamRole)
          : eq(users.teamRole, expectedRole)
      )
    )
    .returning({ id: users.id });
  return { updated: result.length === 1 };
}

// TODO: add feature queries here as your schema grows.
