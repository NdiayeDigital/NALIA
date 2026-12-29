import * as webpush from "web-push";
import type { PushSubscription as WebPushSubscription } from "web-push";
import { eq, or } from "drizzle-orm";
import { notificationEvents, pushSubscriptions } from "../../drizzle/schema";
import { getDb } from "../db";
import { ENV } from "./env";

export type PushMessage = {
  title: string;
  body: string;
  url: string;
  tag?: string;
};

export type NotificationKind = "booking_created" | "booking_cancelled" | "booking_checked_in";

let configured = false;
let configuredSignature = "";

/**
 * Ensures web-push VAPID details are configured whenever keys are available.
 * Returns true on every subsequent call once configured (and reconfigures if env changes).
 */
export function ensurePushConfigured(): boolean {
  if (!ENV.vapidPublicKey || !ENV.vapidPrivateKey) return false;
  const signature = `${ENV.vapidSubject}|${ENV.vapidPublicKey}|${ENV.vapidPrivateKey}`;
  if (!configured || configuredSignature !== signature) {
    webpush.setVapidDetails(ENV.vapidSubject, ENV.vapidPublicKey, ENV.vapidPrivateKey);
    configured = true;
    configuredSignature = signature;
  }
  return true;
}

export function resetPushConfigForTest() {
  configured = false;
  configuredSignature = "";
}

export function getPushPublicKey() {
  return ENV.vapidPublicKey;
}

async function logNotificationEvent(entry: {
  bookingId?: number;
  kind: NotificationKind;
  recipient: string;
  status: "sent" | "failed";
  errorCode?: string | null;
}) {
  try {
    const db = await getDb();
    if (!db) return;
    await db.insert(notificationEvents).values({
      bookingId: entry.bookingId ?? null,
      kind: entry.kind,
      recipient: entry.recipient.slice(0, 320),
      status: entry.status,
      errorCode: entry.errorCode ? entry.errorCode.slice(0, 64) : null,
      sentAt: entry.status === "sent" ? new Date() : null,
    });
  } catch (error) {
    console.warn("[Push] unable to log notification event:", error instanceof Error ? error.message : "unknown");
  }
}

export async function sendPushToBookingAudience(input: {
  salonId: number;
  clientPhoneNormalized: string;
  message: PushMessage;
  bookingId?: number;
  kind?: NotificationKind;
}) {
  const db = await getDb();
  if (!db || !ensurePushConfigured()) return { attempted: 0, delivered: 0 };

  const conditions = [eq(pushSubscriptions.salonId, input.salonId)];
  if (input.clientPhoneNormalized) {
    conditions.push(eq(pushSubscriptions.clientPhoneNormalized, input.clientPhoneNormalized));
  }

  const subscriptions = await db
    .select()
    .from(pushSubscriptions)
    .where(conditions.length === 1 ? conditions[0] : or(...conditions));

  const kind = input.kind ?? "booking_created";
  let delivered = 0;

  for (const subscription of subscriptions) {
    const target: WebPushSubscription = {
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    };
    const isSalonSubscription = subscription.salonId === input.salonId;
    const recipientLabel = isSalonSubscription ? `salon:${input.salonId}` : `client:${input.clientPhoneNormalized}`;

    try {
      await webpush.sendNotification(target, JSON.stringify(input.message));
      delivered += 1;
      await db
        .update(pushSubscriptions)
        .set({ lastUsedAt: new Date() })
        .where(eq(pushSubscriptions.id, subscription.id));
      await logNotificationEvent({
        bookingId: input.bookingId,
        kind,
        recipient: recipientLabel,
        status: "sent",
      });
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, subscription.id));
      }
      await logNotificationEvent({
        bookingId: input.bookingId,
        kind,
        recipient: recipientLabel,
        status: "failed",
        errorCode: statusCode ? String(statusCode) : "SEND_ERROR",
      });
      console.warn(`[Push] delivery failed (${statusCode ?? "unknown"})`);
    }
  }
  return { attempted: subscriptions.length, delivered };
}
