import { trpcClient } from "./trpcClient";

function base64ToBytes(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(char => char.charCodeAt(0)));
}

function isStandalone() {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export async function enablePushNotifications(input: { salonCode?: string; clientPhone?: string }) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { enabled: false, reason: "unsupported" as const };
  }

  const permission = Notification.permission === "granted"
    ? "granted"
    : await Notification.requestPermission();
  if (permission !== "granted") return { enabled: false, reason: "denied" as const };

  const publicKey = await trpcClient.push.publicKey.query();
  if (!publicKey.publicKey) return { enabled: false, reason: "not_configured" as const };

  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing ?? await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64ToBytes(publicKey.publicKey),
  });

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    return { enabled: false, reason: "invalid_subscription" as const };
  }

  await trpcClient.push.subscribe.mutate({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    salonCode: input.salonCode,
    clientPhone: input.clientPhone,
  });

  // Small local hint so the UI can know notifications were enabled on this device.
  try { localStorage.setItem("nalia-push-enabled", "1"); } catch { /* ignore */ }
  return { enabled: true, standalone: isStandalone() } as const;
}
