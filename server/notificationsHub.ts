import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import {
  appNotifications,
  bookingReminders,
  notificationSettings,
  type AppNotificationRow,
  type BookingReminderRow,
} from "../drizzle/schema";
import { getDb, safeDbErrorCode } from "./db";
import { ENV } from "./_core/env";
import {
  getVapidPublicKey,
  isWebPushConfigured,
  sendWebPushForNotification,
} from "./webPush";

export type NotificationChannel = "push" | "whatsapp" | "both";
export type ReminderDeliveryStatus =
  | "scheduled"
  | "sent_push"
  | "sent_whatsapp"
  | "sent_both"
  | "pending_manual"
  | "failed"
  | "cancelled";

export type BroadcastNotification = {
  id: string;
  title: string;
  body: string;
  audience: "all" | "salons" | "clients" | "salon";
  salonCode?: string;
  kind: "announcement" | "booking_reminder" | "system";
  targetUrl?: string;
  createdAt: string;
};

export type ReminderPolicy = {
  autoEnabled: boolean;
  minutesBefore: number;
  channel: NotificationChannel;
};

export type ScheduledReminder = {
  reference: string;
  salonCode: string;
  salonName: string;
  serviceName: string;
  clientName: string;
  clientPhone: string;
  startsAt: string; // ISO string
  minutesBefore: number;
  channel: NotificationChannel;
  whatsappOptIn: boolean;
  status: ReminderDeliveryStatus;
  pushSentAt?: string;
  whatsappSentAt?: string;
  whatsappError?: string;
  scheduledFor: string; // ISO string
  updatedAt: string;
};

export const notificationEmitter = new EventEmitter();
notificationEmitter.setMaxListeners(500);

const allowedMinutes = new Set([15, 30, 60, 120, 360, 1440]);
const VALID_AUDIENCES = new Set(["all", "salons", "clients", "salon"]);
const VALID_KINDS = new Set(["announcement", "booking_reminder", "system"]);
const VALID_CHANNELS = new Set(["push", "whatsapp", "both"]);
const VALID_STATUSES = new Set([
  "scheduled",
  "sent_push",
  "sent_whatsapp",
  "sent_both",
  "pending_manual",
  "failed",
  "cancelled",
]);

let policy: ReminderPolicy = {
  autoEnabled: true,
  minutesBefore: 30,
  channel: "both",
};

// In-memory fallback stores used when DATABASE_URL is unset or before migration 0003 is applied.
const memoryNotifications: BroadcastNotification[] = [];
const remindersByRef = new Map<string, ScheduledReminder>();
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let dbWarningLogged = false;

function warnDbFallback(context: string, error: unknown) {
  if (dbWarningLogged) return;
  dbWarningLogged = true;
  console.warn(
    `[NALIA Notifications] Bascule mémoire temporaire (${context}, code=${safeDbErrorCode(error)}).`,
  );
}

function rowToNotification(row: AppNotificationRow): BroadcastNotification {
  const audience = VALID_AUDIENCES.has(row.audience)
    ? (row.audience as BroadcastNotification["audience"])
    : "all";
  const kind = VALID_KINDS.has(row.kind)
    ? (row.kind as BroadcastNotification["kind"])
    : "announcement";
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    audience,
    salonCode: row.salonCode ?? undefined,
    kind,
    targetUrl: row.targetUrl ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

function rowToReminder(row: BookingReminderRow): ScheduledReminder {
  const channel = VALID_CHANNELS.has(row.channel)
    ? (row.channel as NotificationChannel)
    : "both";
  const status = VALID_STATUSES.has(row.status)
    ? (row.status as ReminderDeliveryStatus)
    : "scheduled";
  return {
    reference: row.reference,
    salonCode: row.salonCode,
    salonName: row.salonName,
    serviceName: row.serviceName,
    clientName: row.clientName,
    clientPhone: row.clientPhone,
    startsAt: row.startsAt.toISOString(),
    minutesBefore: row.minutesBefore,
    channel,
    whatsappOptIn: row.whatsappOptIn,
    status,
    pushSentAt: row.pushSentAt ? row.pushSentAt.toISOString() : undefined,
    whatsappSentAt: row.whatsappSentAt ? row.whatsappSentAt.toISOString() : undefined,
    whatsappError: row.whatsappError ?? undefined,
    scheduledFor: row.scheduledFor.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function safeTargetUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return undefined;
  }
  return trimmed.slice(0, 240);
}

export function emitRealtimeNotification(item: BroadcastNotification) {
  notificationEmitter.emit("notification", item);
}

export async function listBroadcastNotifications(limit = 100): Promise<BroadcastNotification[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const db = await getDb();
  if (db) {
    try {
      const rows = await db
        .select()
        .from(appNotifications)
        .orderBy(desc(appNotifications.createdAt))
        .limit(safeLimit);
      return rows.map(rowToNotification);
    } catch (error) {
      warnDbFallback("listBroadcastNotifications", error);
    }
  }
  return [...memoryNotifications]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, safeLimit);
}

export async function createBroadcastNotification(
  input: Omit<BroadcastNotification, "id" | "createdAt">,
  options?: { targetClientPhone?: string; awaitWebPush?: boolean },
): Promise<BroadcastNotification> {
  const now = new Date();
  const cleanSalonCode = input.salonCode?.trim() ? input.salonCode.trim().toUpperCase().slice(0, 32) : undefined;
  const cleanTargetUrl = safeTargetUrl(input.targetUrl);
  const item: BroadcastNotification = {
    id: `notif-${crypto.randomBytes(6).toString("hex")}`,
    title: input.title.trim().slice(0, 160),
    body: input.body.trim().slice(0, 2000),
    audience: VALID_AUDIENCES.has(input.audience) ? input.audience : "all",
    salonCode: cleanSalonCode,
    kind: VALID_KINDS.has(input.kind) ? input.kind : "announcement",
    targetUrl: cleanTargetUrl,
    createdAt: now.toISOString(),
  };

  let persisted = item;
  const db = await getDb();
  if (db) {
    try {
      const inserted = await db
        .insert(appNotifications)
        .values({
          id: item.id,
          title: item.title,
          body: item.body,
          audience: item.audience,
          salonCode: item.salonCode ?? null,
          kind: item.kind,
          targetUrl: item.targetUrl ?? null,
          createdAt: now,
        })
        .returning();
      persisted = inserted[0] ? rowToNotification(inserted[0]) : item;
      emitRealtimeNotification(persisted);
    } catch (error) {
      warnDbFallback("createBroadcastNotification", error);
      memoryNotifications.unshift(item);
      if (memoryNotifications.length > 100) memoryNotifications.length = 100;
      emitRealtimeNotification(item);
    }
  } else {
    memoryNotifications.unshift(item);
    if (memoryNotifications.length > 100) memoryNotifications.length = 100;
    emitRealtimeNotification(item);
  }

  const pushPromise = sendWebPushForNotification(persisted, {
    targetClientPhone: options?.targetClientPhone,
  }).catch(() => undefined);
  if (options?.awaitWebPush) {
    await pushPromise;
  }

  return persisted;
}

export function getReminderPolicy(): ReminderPolicy {
  return { ...policy };
}

export async function loadReminderPolicy(): Promise<ReminderPolicy> {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db
        .select()
        .from(notificationSettings)
        .where(eq(notificationSettings.id, 1))
        .limit(1);
      const row = rows[0];
      if (row) {
        policy = {
          autoEnabled: row.autoEnabled,
          minutesBefore: allowedMinutes.has(row.minutesBefore) ? row.minutesBefore : 30,
          channel: VALID_CHANNELS.has(row.channel)
            ? (row.channel as NotificationChannel)
            : "both",
        };
      }
      return { ...policy };
    } catch (error) {
      warnDbFallback("loadReminderPolicy", error);
    }
  }
  return { ...policy };
}

export async function updateReminderPolicy(patch: Partial<ReminderPolicy>): Promise<ReminderPolicy> {
  const current = await loadReminderPolicy();
  const nextMinutes =
    typeof patch.minutesBefore === "number" && allowedMinutes.has(patch.minutesBefore)
      ? patch.minutesBefore
      : current.minutesBefore;
  const nextChannel: NotificationChannel =
    patch.channel === "push" || patch.channel === "whatsapp" || patch.channel === "both"
      ? patch.channel
      : current.channel;
  const nextEnabled =
    typeof patch.autoEnabled === "boolean" ? patch.autoEnabled : current.autoEnabled;
  const nextPolicy: ReminderPolicy = {
    autoEnabled: nextEnabled,
    minutesBefore: nextMinutes,
    channel: nextChannel,
  };
  policy = nextPolicy;

  const db = await getDb();
  if (db) {
    try {
      const now = new Date();
      await db
        .insert(notificationSettings)
        .values({
          id: 1,
          autoEnabled: nextPolicy.autoEnabled,
          minutesBefore: nextPolicy.minutesBefore,
          channel: nextPolicy.channel,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: notificationSettings.id,
          set: {
            autoEnabled: nextPolicy.autoEnabled,
            minutesBefore: nextPolicy.minutesBefore,
            channel: nextPolicy.channel,
            updatedAt: now,
          },
        });
    } catch (error) {
      warnDbFallback("updateReminderPolicy", error);
    }
  }

  return { ...nextPolicy };
}

export function normalizeWhatsAppDigits(raw: string): string {
  const cleaned = raw.trim().replace(/[^\d+]/g, "").replace(/^00/, "+");
  const digits = cleaned.replace(/\D/g, "");
  // Default 9-digit local Senegal number to +221
  if (/^\d{9}$/.test(digits)) return `221${digits}`;
  return digits;
}

export function isValidWhatsAppDigits(digits: string): boolean {
  return /^\d{8,15}$/.test(digits);
}

export function buildWhatsAppReminderText(input: {
  clientName: string;
  salonName: string;
  serviceName: string;
  startsAtIso: string;
  reference: string;
  minutesBefore: number;
}): string {
  const dt = new Date(input.startsAtIso);
  const dateLabel = Number.isNaN(dt.getTime())
    ? input.startsAtIso.slice(0, 10)
    : dt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Dakar" });
  const timeLabel = Number.isNaN(dt.getTime())
    ? ""
    : dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
  const delayLabel = input.minutesBefore < 60
    ? `dans ${input.minutesBefore} min`
    : input.minutesBefore === 60
      ? "dans 1 heure"
      : `dans ${Math.round(input.minutesBefore / 60)} h`;

  return [
    `Bonjour ${input.clientName},`,
    `Petit rappel de ${input.salonName} : votre rendez-vous « ${input.serviceName} » est prévu ${delayLabel} (${dateLabel}${timeLabel ? ` à ${timeLabel}` : ""}).`,
    `Référence ticket : ${input.reference}.`,
    `À très bientôt !`,
  ].join("\n");
}

export function buildWhatsAppDeepLink(input: {
  clientPhone: string;
  clientName: string;
  salonName: string;
  serviceName: string;
  startsAtIso: string;
  reference: string;
  minutesBefore: number;
}): string | null {
  const digits = normalizeWhatsAppDigits(input.clientPhone);
  if (!isValidWhatsAppDigits(digits)) return null;
  const text = encodeURIComponent(buildWhatsAppReminderText(input));
  return `https://wa.me/${digits}?text=${text}`;
}

export async function sendWhatsAppCloudMessage(input: {
  toPhone: string;
  body: string;
  templateParams?: string[];
}): Promise<{
  status: "sent_whatsapp" | "pending_manual" | "failed";
  configured: boolean;
  error?: string;
}> {
  if (!ENV.isWhatsappConfigured) {
    return { status: "pending_manual", configured: false };
  }

  const to = normalizeWhatsAppDigits(input.toPhone);
  if (!isValidWhatsAppDigits(to)) {
    return { status: "failed", configured: true, error: "INVALID_PHONE" };
  }

  const endpoint = `https://graph.facebook.com/${encodeURIComponent(ENV.whatsappApiVersion)}/${encodeURIComponent(ENV.whatsappPhoneNumberId)}/messages`;
  const payload = ENV.whatsappTemplateName
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: ENV.whatsappTemplateName,
          language: { code: "fr" },
          ...(input.templateParams?.length
            ? {
                components: [
                  {
                    type: "body",
                    parameters: input.templateParams.map(text => ({ type: "text", text })),
                  },
                ],
              }
            : {}),
        },
      }
    : {
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { preview_url: false, body: input.body.slice(0, 4096) },
      };

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ENV.whatsappAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      console.warn(`[NALIA WhatsApp] Envoi échoué (HTTP ${response.status})`);
      return { status: "failed", configured: true, error: `HTTP_${response.status}` };
    }

    return { status: "sent_whatsapp", configured: true };
  } catch (error) {
    console.warn(`[NALIA WhatsApp] Erreur réseau (${safeDbErrorCode(error)})`);
    return { status: "failed", configured: true, error: "NETWORK_ERROR" };
  }
}

async function persistReminderState(record: ScheduledReminder) {
  remindersByRef.set(record.reference, record);
  const db = await getDb();
  if (!db) return;
  try {
    await db
      .update(bookingReminders)
      .set({
        status: record.status,
        pushSentAt: record.pushSentAt ? new Date(record.pushSentAt) : null,
        whatsappSentAt: record.whatsappSentAt ? new Date(record.whatsappSentAt) : null,
        whatsappError: record.whatsappError ? record.whatsappError.slice(0, 120) : null,
        updatedAt: new Date(record.updatedAt),
      })
      .where(eq(bookingReminders.reference, record.reference));
  } catch (error) {
    warnDbFallback("persistReminderState", error);
  }
}

export async function scheduleBookingReminder(input: {
  reference: string;
  salonCode: string;
  salonName: string;
  serviceName: string;
  clientName: string;
  clientPhone: string;
  startsAt: string | Date;
  minutesBefore?: number;
  channel?: NotificationChannel;
  whatsappOptIn?: boolean;
}): Promise<ScheduledReminder> {
  const currentPolicy = await loadReminderPolicy();
  const ref = input.reference.trim().toUpperCase().slice(0, 32);
  const startsDate = input.startsAt instanceof Date ? input.startsAt : new Date(input.startsAt);
  const startsMs = Number.isNaN(startsDate.getTime()) ? Date.now() : startsDate.getTime();
  const minutesBefore =
    typeof input.minutesBefore === "number" && allowedMinutes.has(input.minutesBefore)
      ? input.minutesBefore
      : currentPolicy.minutesBefore;
  const channel: NotificationChannel =
    input.channel === "push" || input.channel === "whatsapp" || input.channel === "both"
      ? input.channel
      : currentPolicy.channel;
  const whatsappOptIn = input.whatsappOptIn !== false;
  const scheduledForDate = new Date(startsMs - minutesBefore * 60_000);
  const now = new Date();

  const record: ScheduledReminder = {
    reference: ref,
    salonCode: input.salonCode.trim().toUpperCase().slice(0, 32),
    salonName: input.salonName.trim().slice(0, 160),
    serviceName: input.serviceName.trim().slice(0, 160),
    clientName: input.clientName.trim().slice(0, 160),
    clientPhone: input.clientPhone.trim().slice(0, 32),
    startsAt: new Date(startsMs).toISOString(),
    minutesBefore,
    channel,
    whatsappOptIn,
    status: "scheduled",
    scheduledFor: scheduledForDate.toISOString(),
    updatedAt: now.toISOString(),
  };

  const db = await getDb();
  if (db) {
    try {
      const existingRows = await db
        .select()
        .from(bookingReminders)
        .where(eq(bookingReminders.reference, ref))
        .limit(1);
      const existing = existingRows[0];
      if (existing && existing.status !== "scheduled" && existing.status !== "cancelled") {
        const mapped = rowToReminder(existing);
        remindersByRef.set(ref, mapped);
        return mapped;
      }
      if (existing) {
        const updatedRows = await db
          .update(bookingReminders)
          .set({
            salonCode: record.salonCode,
            salonName: record.salonName,
            serviceName: record.serviceName,
            clientName: record.clientName,
            clientPhone: record.clientPhone,
            startsAt: new Date(startsMs),
            minutesBefore: record.minutesBefore,
            channel: record.channel,
            whatsappOptIn: record.whatsappOptIn,
            status: "scheduled",
            scheduledFor: scheduledForDate,
            updatedAt: now,
          })
          .where(eq(bookingReminders.reference, ref))
          .returning();
        const saved = updatedRows[0] ? rowToReminder(updatedRows[0]) : record;
        remindersByRef.set(ref, saved);
        return saved;
      }
      const insertedRows = await db
        .insert(bookingReminders)
        .values({
          reference: record.reference,
          salonCode: record.salonCode,
          salonName: record.salonName,
          serviceName: record.serviceName,
          clientName: record.clientName,
          clientPhone: record.clientPhone,
          startsAt: new Date(startsMs),
          minutesBefore: record.minutesBefore,
          channel: record.channel,
          whatsappOptIn: record.whatsappOptIn,
          status: "scheduled",
          scheduledFor: scheduledForDate,
          updatedAt: now,
        })
        .returning();
      const saved = insertedRows[0] ? rowToReminder(insertedRows[0]) : record;
      remindersByRef.set(ref, saved);
      return saved;
    } catch (error) {
      warnDbFallback("scheduleBookingReminder", error);
    }
  }

  const existing = remindersByRef.get(ref);
  if (existing && existing.status !== "scheduled" && existing.status !== "cancelled") {
    return existing;
  }
  remindersByRef.set(ref, record);
  return record;
}

export async function cancelBookingReminder(reference: string): Promise<void> {
  const ref = reference.trim().toUpperCase().slice(0, 32);
  const now = new Date();

  const db = await getDb();
  if (db) {
    try {
      await db
        .update(bookingReminders)
        .set({ status: "cancelled", updatedAt: now })
        .where(eq(bookingReminders.reference, ref));
    } catch (error) {
      warnDbFallback("cancelBookingReminder", error);
    }
  }

  const existing = remindersByRef.get(ref);
  if (existing) {
    existing.status = "cancelled";
    existing.updatedAt = now.toISOString();
  }
}

function attachWhatsAppUrl(item: ScheduledReminder) {
  return {
    ...item,
    whatsappUrl: buildWhatsAppDeepLink({
      clientPhone: item.clientPhone,
      clientName: item.clientName,
      salonName: item.salonName,
      serviceName: item.serviceName,
      startsAtIso: item.startsAt,
      reference: item.reference,
      minutesBefore: item.minutesBefore,
    }),
  };
}

export async function listScheduledReminders() {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db
        .select()
        .from(bookingReminders)
        .orderBy(asc(bookingReminders.startsAt))
        .limit(300);
      return rows.map(rowToReminder).map(attachWhatsAppUrl);
    } catch (error) {
      warnDbFallback("listScheduledReminders", error);
    }
  }

  return Array.from(remindersByRef.values())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map(attachWhatsAppUrl);
}

export async function dispatchReminder(record: ScheduledReminder): Promise<ScheduledReminder> {
  const nowIso = new Date().toISOString();
  const textBody = buildWhatsAppReminderText({
    clientName: record.clientName,
    salonName: record.salonName,
    serviceName: record.serviceName,
    startsAtIso: record.startsAt,
    reference: record.reference,
    minutesBefore: record.minutesBefore,
  });
  const shortDelay =
    record.minutesBefore < 60 ? `${record.minutesBefore} min` : `${Math.round(record.minutesBefore / 60)} h`;

  let pushOk = false;
  let waStatus: "sent_whatsapp" | "pending_manual" | "failed" | "skipped" = "skipped";

  // 1) Push / SSE real-time notification persisted in database + Web Push background delivery
  if (record.channel === "push" || record.channel === "both") {
    await createBroadcastNotification(
      {
        title: `Rappel RDV (${shortDelay}) · ${record.salonName}`,
        body: `${record.clientName}, votre rendez-vous « ${record.serviceName} » commence dans ${shortDelay} (réf. ${record.reference}).`,
        audience: "clients",
        salonCode: record.salonCode,
        kind: "booking_reminder",
        targetUrl: `/ticket/${encodeURIComponent(record.reference)}`,
      },
      { targetClientPhone: record.clientPhone, awaitWebPush: true },
    );
    record.pushSentAt = nowIso;
    pushOk = true;
  }

  // 2) Automatic WhatsApp Cloud API delivery (if opted in & configured)
  if ((record.channel === "whatsapp" || record.channel === "both") && record.whatsappOptIn) {
    const dt = new Date(record.startsAt);
    const timeLabel = Number.isNaN(dt.getTime())
      ? ""
      : dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
    const res = await sendWhatsAppCloudMessage({
      toPhone: record.clientPhone,
      body: textBody,
      templateParams: [record.clientName, record.salonName, record.serviceName, timeLabel, record.reference],
    });
    waStatus = res.status;
    if (res.status === "sent_whatsapp") {
      record.whatsappSentAt = nowIso;
      record.whatsappError = undefined;
    } else if (res.status === "failed") {
      record.whatsappError = res.error;
    }
  }

  if (pushOk && waStatus === "sent_whatsapp") {
    record.status = "sent_both";
  } else if (waStatus === "sent_whatsapp") {
    record.status = "sent_whatsapp";
  } else if (waStatus === "pending_manual") {
    record.status = "pending_manual";
  } else if (waStatus === "failed") {
    record.status = pushOk ? "sent_push" : "failed";
  } else if (pushOk) {
    record.status = "sent_push";
  }

  record.updatedAt = new Date().toISOString();
  await persistReminderState(record);
  return record;
}

export async function dispatchReminderByReference(reference: string): Promise<ScheduledReminder | null> {
  const ref = reference.trim().toUpperCase().slice(0, 32);
  let record: ScheduledReminder | undefined;

  const db = await getDb();
  if (db) {
    try {
      const rows = await db
        .select()
        .from(bookingReminders)
        .where(eq(bookingReminders.reference, ref))
        .limit(1);
      if (rows[0]) {
        record = rowToReminder(rows[0]);
      } else {
        return null;
      }
    } catch (error) {
      warnDbFallback("dispatchReminderByReference", error);
    }
  }

  if (!record) {
    record = remindersByRef.get(ref);
  }
  if (!record || record.status === "cancelled") return null;
  return dispatchReminder(record);
}

export async function runDueRemindersTick(): Promise<number> {
  const currentPolicy = await loadReminderPolicy();
  if (!currentPolicy.autoEnabled) return 0;
  const now = new Date();
  const nowMs = now.getTime();
  let processed = 0;

  const db = await getDb();
  if (db) {
    try {
      const dueRows = await db
        .select()
        .from(bookingReminders)
        .where(and(eq(bookingReminders.status, "scheduled"), lte(bookingReminders.scheduledFor, now)))
        .orderBy(asc(bookingReminders.scheduledFor))
        .limit(50);

      for (const row of dueRows) {
        const startsMs = row.startsAt.getTime();
        if (nowMs > startsMs + 30 * 60_000) {
          await db
            .update(bookingReminders)
            .set({ status: "cancelled", updatedAt: now })
            .where(and(eq(bookingReminders.reference, row.reference), eq(bookingReminders.status, "scheduled")));
          continue;
        }
        // Atomic claim prevents duplicate sends across concurrent serverless invocations
        const claimed = await db
          .update(bookingReminders)
          .set({ status: "sent_push", updatedAt: now })
          .where(and(eq(bookingReminders.reference, row.reference), eq(bookingReminders.status, "scheduled")))
          .returning();
        if (!claimed[0]) continue;
        await dispatchReminder(rowToReminder(claimed[0]));
        processed += 1;
      }
      return processed;
    } catch (error) {
      warnDbFallback("runDueRemindersTick", error);
    }
  }

  for (const record of remindersByRef.values()) {
    if (record.status !== "scheduled") continue;
    const dueMs = new Date(record.scheduledFor).getTime();
    const startsMs = new Date(record.startsAt).getTime();
    if (Number.isNaN(dueMs) || Number.isNaN(startsMs)) continue;
    if (nowMs > startsMs + 30 * 60_000) {
      record.status = "cancelled";
      record.updatedAt = new Date().toISOString();
      continue;
    }
    if (nowMs >= dueMs) {
      record.status = "sent_push";
      await dispatchReminder(record);
      processed += 1;
    }
  }

  return processed;
}

export function startReminderScheduler() {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void runDueRemindersTick().catch(err => {
      console.warn(`[NALIA Reminders] Tick error (${safeDbErrorCode(err)})`);
    });
  }, 60_000);
  if (typeof schedulerTimer.unref === "function") {
    schedulerTimer.unref();
  }
}

export async function getNotificationCapabilities() {
  const currentPolicy = await loadReminderPolicy();
  const db = await getDb();
  return {
    realtimeStream: true,
    webPushConfigured: isWebPushConfigured(),
    vapidPublicKey: getVapidPublicKey(),
    whatsappAutoConfigured: ENV.isWhatsappConfigured,
    defaultMinutesBefore: currentPolicy.minutesBefore,
    policy: currentPolicy,
    persistentStorage: Boolean(db),
  };
}
