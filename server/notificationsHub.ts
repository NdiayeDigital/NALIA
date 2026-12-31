import { EventEmitter } from "node:events";
import { ENV } from "./_core/env";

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

let policy: ReminderPolicy = {
  autoEnabled: true,
  minutesBefore: 30,
  channel: "both",
};

const remindersByRef = new Map<string, ScheduledReminder>();
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let broadcastCallback: ((item: Omit<BroadcastNotification, "id" | "createdAt">) => BroadcastNotification) | null = null;

export function registerNotificationBroadcaster(
  fn: (item: Omit<BroadcastNotification, "id" | "createdAt">) => BroadcastNotification,
) {
  broadcastCallback = fn;
}

export function emitRealtimeNotification(item: BroadcastNotification) {
  notificationEmitter.emit("notification", item);
}

export function getReminderPolicy(): ReminderPolicy {
  return { ...policy };
}

export function updateReminderPolicy(patch: Partial<ReminderPolicy>): ReminderPolicy {
  const nextMinutes =
    typeof patch.minutesBefore === "number" && allowedMinutes.has(patch.minutesBefore)
      ? patch.minutesBefore
      : policy.minutesBefore;
  const nextChannel: NotificationChannel =
    patch.channel === "push" || patch.channel === "whatsapp" || patch.channel === "both"
      ? patch.channel
      : policy.channel;
  const nextEnabled = typeof patch.autoEnabled === "boolean" ? patch.autoEnabled : policy.autoEnabled;
  policy = {
    autoEnabled: nextEnabled,
    minutesBefore: nextMinutes,
    channel: nextChannel,
  };
  return { ...policy };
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
      const errBody = await response.text().catch(() => "");
      console.warn(`[NALIA WhatsApp] Envoi échoué (${response.status}):`, errBody.slice(0, 200));
      return { status: "failed", configured: true, error: `HTTP_${response.status}` };
    }

    return { status: "sent_whatsapp", configured: true };
  } catch (error) {
    console.warn("[NALIA WhatsApp] Erreur réseau:", error instanceof Error ? error.message : "UNKNOWN");
    return { status: "failed", configured: true, error: "NETWORK_ERROR" };
  }
}

export function scheduleBookingReminder(input: {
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
}): ScheduledReminder {
  const ref = input.reference.trim().toUpperCase();
  const startsDate = input.startsAt instanceof Date ? input.startsAt : new Date(input.startsAt);
  const startsMs = Number.isNaN(startsDate.getTime()) ? Date.now() : startsDate.getTime();
  const minutesBefore =
    typeof input.minutesBefore === "number" && allowedMinutes.has(input.minutesBefore)
      ? input.minutesBefore
      : policy.minutesBefore;
  const channel: NotificationChannel =
    input.channel === "push" || input.channel === "whatsapp" || input.channel === "both"
      ? input.channel
      : policy.channel;
  const whatsappOptIn = input.whatsappOptIn !== false;
  const scheduledForIso = new Date(startsMs - minutesBefore * 60_000).toISOString();
  const nowIso = new Date().toISOString();

  const existing = remindersByRef.get(ref);
  if (existing && existing.status !== "scheduled" && existing.status !== "cancelled") {
    return existing;
  }

  const record: ScheduledReminder = {
    reference: ref,
    salonCode: input.salonCode.trim().toUpperCase(),
    salonName: input.salonName.trim(),
    serviceName: input.serviceName.trim(),
    clientName: input.clientName.trim(),
    clientPhone: input.clientPhone.trim(),
    startsAt: new Date(startsMs).toISOString(),
    minutesBefore,
    channel,
    whatsappOptIn,
    status: "scheduled",
    scheduledFor: scheduledForIso,
    updatedAt: nowIso,
  };
  remindersByRef.set(ref, record);
  return record;
}

export function cancelBookingReminder(reference: string) {
  const ref = reference.trim().toUpperCase();
  const existing = remindersByRef.get(ref);
  if (!existing) return;
  existing.status = "cancelled";
  existing.updatedAt = new Date().toISOString();
}

export function listScheduledReminders() {
  return Array.from(remindersByRef.values())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map(item => ({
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
    }));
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

  // 1) Push / SSE real-time notification
  if ((record.channel === "push" || record.channel === "both") && broadcastCallback) {
    broadcastCallback({
      title: `Rappel RDV (${shortDelay}) · ${record.salonName}`,
      body: `${record.clientName}, votre rendez-vous « ${record.serviceName} » commence dans ${shortDelay} (réf. ${record.reference}).`,
      audience: "clients",
      salonCode: record.salonCode,
      kind: "booking_reminder",
      targetUrl: `/ticket/${encodeURIComponent(record.reference)}`,
    });
    record.pushSentAt = nowIso;
    pushOk = true;
  }

  // 2) Automatic WhatsApp Cloud API delivery (if opted in & enabled)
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
    record.status = pushOk ? "pending_manual" : "pending_manual";
  } else if (waStatus === "failed") {
    record.status = pushOk ? "sent_push" : "failed";
  } else if (pushOk) {
    record.status = "sent_push";
  }

  record.updatedAt = new Date().toISOString();
  return record;
}

export async function dispatchReminderByReference(reference: string): Promise<ScheduledReminder | null> {
  const ref = reference.trim().toUpperCase();
  const record = remindersByRef.get(ref);
  if (!record || record.status === "cancelled") return null;
  return dispatchReminder(record);
}

export async function runDueRemindersTick(): Promise<number> {
  if (!policy.autoEnabled) return 0;
  const now = Date.now();
  let processed = 0;

  for (const record of remindersByRef.values()) {
    if (record.status !== "scheduled") continue;
    const dueMs = new Date(record.scheduledFor).getTime();
    const startsMs = new Date(record.startsAt).getTime();
    if (Number.isNaN(dueMs) || Number.isNaN(startsMs)) continue;
    // Skip reminders for appointments more than 30 min in the past
    if (now > startsMs + 30 * 60_000) {
      record.status = "cancelled";
      record.updatedAt = new Date().toISOString();
      continue;
    }
    if (now >= dueMs) {
      // Lock status synchronously to prevent overlapping ticks from double-sending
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
      console.warn("[NALIA Reminders] Tick error:", err instanceof Error ? err.message : "UNKNOWN");
    });
  }, 60_000);
  // Don't block Node exit during tests/scripts
  if (typeof schedulerTimer.unref === "function") {
    schedulerTimer.unref();
  }
}

export function getNotificationCapabilities() {
  return {
    realtimeStream: true,
    whatsappAutoConfigured: ENV.isWhatsappConfigured,
    defaultMinutesBefore: policy.minutesBefore,
    policy: getReminderPolicy(),
  };
}
