// Client-side notification preference helper using Service Worker, browser Notifications API, and subtle chime.

const PREF_KEY = "nalia-notifications-enabled";

export type NotificationPermissionState = "granted" | "denied" | "default" | "unsupported";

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

export async function enableNotifications(): Promise<{
  enabled: boolean;
  permission: NotificationPermissionState;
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
  if (Notification.permission === "granted") {
    return { enabled: true, permission: "granted" };
  }
  if (Notification.permission === "denied") {
    return { enabled: true, permission: "denied", reason: "denied" };
  }
  try {
    const permission = await Notification.requestPermission();
    return {
      enabled: true,
      permission,
      reason: permission === "denied" ? "denied" : undefined,
    };
  } catch {
    return { enabled: true, permission: getNotificationPermissionState() };
  }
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
export async function enablePushNotifications(_input?: {
  salonCode?: string;
  clientPhone?: string;
}) {
  return enableNotifications();
}
