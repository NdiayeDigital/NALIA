// Client-side notification preference helper using Service Worker, Web Push (VAPID), browser Notifications API, and subtle chime.
import { trpcClient } from "./trpcClient";

const PREF_KEY = "nalia-notifications-enabled";

export type NotificationPermissionState = "granted" | "denied" | "default" | "unsupported";

export type PushSubscriptionContext = {
  salonCode?: string;
  reference?: string;
  ticketToken?: string;
  clientPhone?: string;
};

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export function areNotificationsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(PREF_KEY) === "1";
  } catch {
    return false;
  }
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

export async function syncPushSubscription(
  context?: PushSubscriptionContext,
): Promise<{ subscribed: boolean; reason?: "unsupported" | "permission" | "not_configured" | "error" }> {
  if (!isWebPushSupported()) {
    return { subscribed: false, reason: "unsupported" };
  }
  if (Notification.permission !== "granted") {
    return { subscribed: false, reason: "permission" };
  }
  try {
    const config = await trpcClient.notifications.vapidPublicKey.query();
    if (!config.configured || !config.publicKey) {
      return { subscribed: false, reason: "not_configured" };
    }
    const registration = await navigator.serviceWorker.ready;
    if (!registration?.pushManager) {
      return { subscribed: false, reason: "unsupported" };
    }
    const applicationServerKey = urlBase64ToUint8Array(config.publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }
    const json = subscription.toJSON();
    const endpoint = json.endpoint ?? subscription.endpoint;
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!endpoint || !p256dh || !auth) {
      return { subscribed: false, reason: "error" };
    }
    await trpcClient.notifications.subscribePush.mutate({
      endpoint,
      keys: { p256dh, auth },
      salonCode: context?.salonCode,
      clientPhone: context?.clientPhone,
      reference: context?.reference,
      ticketToken: context?.ticketToken,
    });
    return { subscribed: true };
  } catch {
    return { subscribed: false, reason: "error" };
  }
}

export async function enableNotifications(context?: PushSubscriptionContext): Promise<{
  enabled: boolean;
  permission: NotificationPermissionState;
  backgroundSubscribed?: boolean;
  reason?: "unsupported" | "denied";
}> {
  if (typeof window === "undefined") {
    return { enabled: false, permission: "unsupported", reason: "unsupported" };
  }
  try {
    localStorage.setItem(PREF_KEY, "1");
  } catch {
    // ignore storage restrictions
  }
  if (!("Notification" in window)) {
    return { enabled: true, permission: "unsupported", reason: "unsupported" };
  }
  let permission: NotificationPermissionState = Notification.permission;
  if (permission === "default") {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = getNotificationPermissionState();
    }
  }
  if (permission === "denied") {
    return { enabled: true, permission: "denied", backgroundSubscribed: false, reason: "denied" };
  }
  if (permission === "granted") {
    const pushRes = await syncPushSubscription(context);
    return {
      enabled: true,
      permission: "granted",
      backgroundSubscribed: pushRes.subscribed,
    };
  }
  return { enabled: true, permission };
}

export function playNotificationChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Gentle two-note WhatsApp-like chime
    const playTone = (freq: number, start: number, duration: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    };

    playTone(659.25, now, 0.16, 0.08);
    playTone(880, now + 0.11, 0.24, 0.09);

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 600);
  } catch {
    // Autoplay blocked or AudioContext unavailable — silent fallback
  }
}

function isSafeRelativeUrl(url?: string): string {
  if (typeof url === "string" && url.startsWith("/") && !url.startsWith("//") && !url.includes("\\")) {
    return url;
  }
  return "/";
}

export function showBrowserNotification(
  title: string,
  body: string,
  url?: string,
  tag?: string,
) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  const safeUrl = isSafeRelativeUrl(url);
  const resolvedTag = tag || `nalia-${Date.now()}`;

  // Prefer Service Worker notifications so mobile/desktop OS displays them like WhatsApp
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.ready
      .then((registration) => {
        if (registration && typeof registration.showNotification === "function") {
          return registration.showNotification(title, {
            body,
            icon: "/brand/nalia-app-icon.png",
            badge: "/brand/nalia-app-icon.png",
            tag: resolvedTag,
            renotify: true,
            vibrate: [200, 100, 200],
            data: { url: safeUrl },
          } as NotificationOptions);
        }
        return undefined;
      })
      .catch(() => {
        try {
          const notification = new Notification(title, {
            body,
            icon: "/brand/nalia-app-icon.png",
            tag: resolvedTag,
          });
          notification.onclick = () => {
            window.focus();
            window.location.href = safeUrl;
          };
        } catch {
          // ignore in restricted webviews
        }
      });
    return;
  }

  try {
    const notification = new Notification(title, {
      body,
      icon: "/brand/nalia-app-icon.png",
      tag: resolvedTag,
    });
    notification.onclick = () => {
      window.focus();
      window.location.href = safeUrl;
    };
  } catch {
    // ignore in restricted webviews
  }
}

// Keep backward-compatible export name used in existing views
export async function enablePushNotifications(input?: PushSubscriptionContext) {
  return enableNotifications(input);
}
