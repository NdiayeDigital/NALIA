import { sendNotification, setVapidDetails } from "web-push";
import { eq } from "drizzle-orm";
import { pushSubscriptions } from "../drizzle/schema";
import { getDb, safeDbErrorCode } from "./db";
import { ENV } from "./_core/env";

export type PushScopeRole = "client" | "salon" | "admin";

export type StoredPushSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
  salonId: number | null;
  salonCode: string | null;
  scopeRole: PushScopeRole;
  clientPhoneNormalized: string | null;
  userId: number | null;
  createdAt: string;
  lastUsedAt: string | null;
};

export type PushNotificationPayload = {
  id: string;
  title: string;
  body: string;
  audience: "all" | "salons" | "clients" | "salon";
  salonCode?: string;
  kind: "announcement" | "booking_reminder" | "system";
  targetUrl?: string;
};

const memorySubscriptions = new Map<string, StoredPushSubscription>();
let configuredKeyFingerprint = "";

function normalizePhoneTail(raw?: string | null): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

function normalizeScopeRole(raw?: string | null): PushScopeRole {
  if (raw === "admin" || raw === "salon") return raw;
  return "client";
}

function isMissingColumnError(error: unknown): boolean {
  const code = safeDbErrorCode(error);
  return code === "42703" || code === "42P01";
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "::1" ||
    host === "[::1]" ||
    host === "0.0.0.0"
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function isValidPushEndpoint(endpoint: string): boolean {
  if (typeof endpoint !== "string") return false;
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isValidBase64UrlKey(value: string, minLen = 16, maxLen = 255): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) return false;
  return /^[A-Za-z0-9+/=_-]+$/.test(trimmed);
}

export function isWebPushConfigured(): boolean {
  return ENV.isWebPushConfigured;
}

export function getVapidPublicKey(): string | null {
  return ENV.vapidPublicKey || null;
}

function ensureVapidConfigured(): boolean {
  if (!ENV.isWebPushConfigured) return false;
  const fingerprint = `${ENV.vapidPublicKey}:${ENV.vapidSubject}`;
  if (configuredKeyFingerprint === fingerprint) return true;
  try {
    setVapidDetails(ENV.vapidSubject, ENV.vapidPublicKey, ENV.vapidPrivateKey);
    configuredKeyFingerprint = fingerprint;
    return true;
  } catch (error) {
    console.warn(`[NALIA WebPush] Configuration VAPID invalide (${safeDbErrorCode(error)}).`);
    return false;
  }
}

function sanitizeNotificationUrl(raw?: string): string {
  if (typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\")) {
    return raw.slice(0, 240);
  }
  return "/";
}

export function selectPushTargetsForNotification(
  subscriptions: StoredPushSubscription[],
  notification: PushNotificationPayload,
  options?: { targetClientPhone?: string },
): StoredPushSubscription[] {
  const isAdminAlert = notification.targetUrl === "/#admin";
  const targetSalonCode = notification.salonCode?.trim().toUpperCase() || null;
  const targetPhoneTail = normalizePhoneTail(options?.targetClientPhone);

  return subscriptions.filter(sub => {
    if (!isValidPushEndpoint(sub.endpoint)) return false;
    const isAdmin = sub.scopeRole === "admin";
    const isSalon = sub.scopeRole === "salon" || sub.salonId !== null || Boolean(sub.salonCode);

    // Internal admin alerts go strictly to admin devices.
    if (isAdminAlert) return isAdmin;

    if (notification.audience === "all") return true;

    if (notification.audience === "salons") {
      return isAdmin || isSalon;
    }

    if (notification.audience === "salon") {
      if (isAdmin) return true;
      if (!targetSalonCode) return isSalon;
      return Boolean(sub.salonCode && sub.salonCode.toUpperCase() === targetSalonCode);
    }

    if (notification.audience === "clients") {
      if (isAdmin) return true;
      // Specific booking reminders only go to the matching client's phone.
      if (targetPhoneTail.length >= 8) {
        return normalizePhoneTail(sub.clientPhoneNormalized) === targetPhoneTail;
      }
      return sub.scopeRole === "client" || Boolean(sub.clientPhoneNormalized);
    }

    return false;
  });
}

export async function savePushSubscription(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  salonId?: number | null;
  salonCode?: string | null;
  scopeRole?: PushScopeRole;
  clientPhoneNormalized?: string | null;
  userId?: number | null;
}): Promise<{ saved: true; endpoint: string }> {
  const endpoint = input.endpoint.trim();
  const p256dh = input.p256dh.trim();
  const auth = input.auth.trim();
  if (!isValidPushEndpoint(endpoint)) throw new Error("INVALID_ENDPOINT");
  if (!isValidBase64UrlKey(p256dh, 20, 255) || !isValidBase64UrlKey(auth, 12, 255)) {
    throw new Error("INVALID_KEYS");
  }

  const now = new Date();
  const scopeRole = normalizeScopeRole(input.scopeRole);
  const cleanSalonCode = input.salonCode?.trim() ? input.salonCode.trim().toUpperCase().slice(0, 32) : null;
  const cleanPhone = input.clientPhoneNormalized?.trim()
    ? input.clientPhoneNormalized.trim().replace(/[^\d+]/g, "").slice(0, 32)
    : null;
  const salonId = typeof input.salonId === "number" && Number.isInteger(input.salonId) && input.salonId > 0
    ? input.salonId
    : null;
  const userId = typeof input.userId === "number" && Number.isInteger(input.userId) && input.userId > 0
    ? input.userId
    : null;

  const record: StoredPushSubscription = {
    endpoint,
    p256dh,
    auth,
    salonId,
    salonCode: cleanSalonCode,
    scopeRole,
    clientPhoneNormalized: cleanPhone,
    userId,
    createdAt: now.toISOString(),
    lastUsedAt: now.toISOString(),
  };

  const db = await getDb();
  if (db) {
    try {
      await db
        .insert(pushSubscriptions)
        .values({
          endpoint,
          p256dh,
          auth,
          salonId,
          salonCode: cleanSalonCode,
          scopeRole,
          clientPhoneNormalized: cleanPhone,
          userId,
          createdAt: now,
          lastUsedAt: now,
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: {
            p256dh,
            auth,
            salonId,
            salonCode: cleanSalonCode,
            scopeRole,
            clientPhoneNormalized: cleanPhone,
            userId,
            lastUsedAt: now,
          },
        });
      memorySubscriptions.set(endpoint, record);
      return { saved: true, endpoint };
    } catch (error) {
      if (isMissingColumnError(error)) {
        try {
          await db
            .insert(pushSubscriptions)
            .values({
              endpoint,
              p256dh,
              auth,
              salonId,
              clientPhoneNormalized: cleanPhone,
              userId,
              createdAt: now,
              lastUsedAt: now,
            })
            .onConflictDoUpdate({
              target: pushSubscriptions.endpoint,
              set: {
                p256dh,
                auth,
                salonId,
                clientPhoneNormalized: cleanPhone,
                userId,
                lastUsedAt: now,
              },
            });
          memorySubscriptions.set(endpoint, record);
          return { saved: true, endpoint };
        } catch (fallbackErr) {
          console.warn(`[NALIA WebPush] Base save fallback failed (code=${safeDbErrorCode(fallbackErr)}).`);
        }
      } else {
        console.warn(`[NALIA WebPush] Save failed (code=${safeDbErrorCode(error)}).`);
      }
    }
  }

  memorySubscriptions.set(endpoint, record);
  return { saved: true, endpoint };
}

export async function removePushSubscription(endpointRaw: string): Promise<{ removed: boolean }> {
  const endpoint = endpointRaw.trim();
  const existed = memorySubscriptions.delete(endpoint);
  const db = await getDb();
  if (db) {
    try {
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
      return { removed: true };
    } catch (error) {
      if (!isMissingColumnError(error)) {
        console.warn(`[NALIA WebPush] Delete failed (code=${safeDbErrorCode(error)}).`);
      }
    }
  }
  return { removed: existed };
}

export async function listPushSubscriptionsForDelivery(): Promise<StoredPushSubscription[]> {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db
        .select({
          endpoint: pushSubscriptions.endpoint,
          p256dh: pushSubscriptions.p256dh,
          auth: pushSubscriptions.auth,
          salonId: pushSubscriptions.salonId,
          salonCode: pushSubscriptions.salonCode,
          scopeRole: pushSubscriptions.scopeRole,
          clientPhoneNormalized: pushSubscriptions.clientPhoneNormalized,
          userId: pushSubscriptions.userId,
          createdAt: pushSubscriptions.createdAt,
          lastUsedAt: pushSubscriptions.lastUsedAt,
        })
        .from(pushSubscriptions);
      return rows.map(row => ({
        endpoint: row.endpoint,
        p256dh: row.p256dh,
        auth: row.auth,
        salonId: row.salonId ?? null,
        salonCode: row.salonCode ?? null,
        scopeRole: normalizeScopeRole(row.scopeRole),
        clientPhoneNormalized: row.clientPhoneNormalized ?? null,
        userId: row.userId ?? null,
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
      }));
    } catch (error) {
      if (isMissingColumnError(error)) {
        try {
          const rows = await db
            .select({
              endpoint: pushSubscriptions.endpoint,
              p256dh: pushSubscriptions.p256dh,
              auth: pushSubscriptions.auth,
              salonId: pushSubscriptions.salonId,
              clientPhoneNormalized: pushSubscriptions.clientPhoneNormalized,
              userId: pushSubscriptions.userId,
              createdAt: pushSubscriptions.createdAt,
              lastUsedAt: pushSubscriptions.lastUsedAt,
            })
            .from(pushSubscriptions);
          return rows.map(row => ({
            endpoint: row.endpoint,
            p256dh: row.p256dh,
            auth: row.auth,
            salonId: row.salonId ?? null,
            salonCode: null,
            scopeRole: row.salonId ? "salon" : "client",
            clientPhoneNormalized: row.clientPhoneNormalized ?? null,
            userId: row.userId ?? null,
            createdAt: row.createdAt.toISOString(),
            lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
          }));
        } catch (fallbackErr) {
          console.warn(`[NALIA WebPush] Base list fallback failed (code=${safeDbErrorCode(fallbackErr)}).`);
        }
      } else {
        console.warn(`[NALIA WebPush] List failed (code=${safeDbErrorCode(error)}).`);
      }
    }
  }
  return Array.from(memorySubscriptions.values());
}

export async function sendWebPushForNotification(
  notification: PushNotificationPayload,
  options?: { targetClientPhone?: string },
): Promise<{ sent: number; failed: number; pruned: number; skipped?: boolean }> {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0, pruned: 0, skipped: true };
  }

  const allSubs = await listPushSubscriptionsForDelivery();
  const targets = selectPushTargetsForNotification(allSubs, notification, options);
  if (targets.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }

  const payloadJson = JSON.stringify({
    title: notification.title,
    body: notification.body,
    url: sanitizeNotificationUrl(notification.targetUrl),
    tag: notification.id,
  });

  let sent = 0;
  let failed = 0;
  let pruned = 0;
  const BATCH_SIZE = 20;

  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async sub => {
        try {
          await sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payloadJson,
            { TTL: 86_400, urgency: "high" },
          );
          sent += 1;
        } catch (error) {
          const statusCode = (error as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await removePushSubscription(sub.endpoint);
            pruned += 1;
          } else {
            failed += 1;
          }
        }
      }),
    );
  }

  return { sent, failed, pruned };
}

export function clearMemoryPushSubscriptionsForTest() {
  memorySubscriptions.clear();
}
