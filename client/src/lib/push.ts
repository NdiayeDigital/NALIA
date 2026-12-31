// Client-side notification preference helper using in-app and browser Notifications API.
// Uses in-app notifications synced via NALIA + optional native browser Notification API.

const PREF_KEY = "nalia-notifications-enabled";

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
  reason?: "unsupported" | "denied";
}> {
  if (typeof window === "undefined")
    return { enabled: false, reason: "unsupported" };
  try {
    localStorage.setItem(PREF_KEY, "1");
  } catch {
    // ignore storage restrictions
  }
  if ("Notification" in window) {
    if (Notification.permission === "granted") {
      return { enabled: true };
    }
    if (Notification.permission === "denied") {
      return { enabled: true, reason: "denied" };
    }
    try {
      const permission = await Notification.requestPermission();
      return {
        enabled: true,
        reason: permission === "denied" ? "denied" : undefined,
      };
    } catch {
      return { enabled: true };
    }
  }
  return { enabled: true };
}

export function showBrowserNotification(
  title: string,
  body: string,
  url?: string
) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    const notification = new Notification(title, {
      body,
      icon: "/brand/nalia-app-icon.png",
    });
    if (url) {
      notification.onclick = () => {
        window.focus();
        window.location.href = url;
      };
    }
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
