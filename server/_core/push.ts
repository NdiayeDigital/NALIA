import * as webpush from "web-push";
import type { PushSubscription as WebPushSubscription } from "web-push";
import { and, eq, or } from "drizzle-orm";
import { pushSubscriptions } from "../../drizzle/schema";
import { getDb } from "../db";
import { ENV } from "./env";

export type PushMessage = {
  title: string;
  body: string;
  url: string;
  tag?: string;
};

let configured = false;
function configure() {
  if (configured || !ENV.vapidPublicKey || !ENV.vapidPrivateKey) return false;
  webpush.setVapidDetails(ENV.vapidSubject, ENV.vapidPublicKey, ENV.vapidPrivateKey);
  configured = true;
  return true;
}

export function getPushPublicKey() {
  return ENV.vapidPublicKey;
}

export async function sendPushToBookingAudience(input: {
  salonId: number;
  clientPhoneNormalized?: string;
  message: PushMessage;
}) {
  const db = await getDb();
  if (!db || !configure()) return { attempted: 0, delivered: 0 };

  const filters = [eq(pushSubscriptions.salonId, input.salonId)];
  if (input.clientPhoneNormalized) {
    filters.push(eq(pushSubscriptions.clientPhoneNormalized, input.clientPhoneNormalized));
  }

  const subscriptions = await db.select().from(pushSubscriptions).where(
    input.clientPhoneNormalized ? or(...filters) : eq(pushSubscriptions.salonId, input.salonId)
  );

  let delivered = 0;
  for (const subscription of subscriptions) {
    const target: WebPushSubscription = {
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    };
    try {
      await webpush.sendNotification(target, JSON.stringify(input.message));
      delivered += 1;
      await db.update(pushSubscriptions).set({ lastUsedAt: new Date() }).where(eq(pushSubscriptions.id, subscription.id));
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, subscription.id));
      }
      console.warn(`[Push] delivery failed (${statusCode ?? "unknown"})`);
    }
  }
  return { attempted: subscriptions.length, delivered };
}
