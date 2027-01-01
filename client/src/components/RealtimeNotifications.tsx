import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useLocation } from "wouter";
import { useAuthSession } from "@/contexts/AuthContext";
import { sanitizeSafeUrl, useDemo } from "@/lib/demoStore";
import {
  getNotificationPermissionState,
  playNotificationChime,
  showBrowserNotification,
  syncPushSubscription,
} from "@/lib/push";
import { trpcClient } from "@/lib/trpcClient";

export type IncomingNotification = {
  id: string;
  title: string;
  body: string;
  audience: "all" | "salons" | "clients" | "salon";
  salonCode?: string;
  kind: "announcement" | "booking_reminder" | "system";
  createdAt: string;
  targetUrl?: string;
};

const SEEN_STORAGE_KEY = "nalia-seen-toast-notifs";
const MAX_VISIBLE_TOASTS = 3;

function readSeenIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter(v => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function writeSeenIds(ids: Set<string>) {
  try {
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-120)));
  } catch {
    // ignore quota errors
  }
}

function isMatchingAudience(
  item: IncomingNotification,
  role: string | undefined,
  activeSalonCode: string | undefined,
): boolean {
  if (item.audience === "all") return true;
  if (role === "admin") return true;
  const isSalonAccount = role === "salon" || role === "pro" || Boolean(activeSalonCode);
  if (item.audience === "salons") return isSalonAccount;
  if (item.audience === "salon") {
    if (!item.salonCode) return isSalonAccount;
    return Boolean(activeSalonCode && activeSalonCode.toUpperCase() === item.salonCode.toUpperCase());
  }
  if (item.audience === "clients") return true;
  return false;
}

export default function RealtimeNotifications() {
  const { user } = useAuthSession();
  const { data, addNotification } = useDemo();
  const [, navigate] = useLocation();
  const [toasts, setToasts] = useState<IncomingNotification[]>([]);
  const seenRef = useRef<Set<string>>(readSeenIds());
  const timersRef = useRef<Map<string, number>>(new Map());
  const roleRef = useRef<string | undefined>(user?.role);
  const salonCodeRef = useRef<string | undefined>(data.activeSalonCode);
  const hasHydratedRef = useRef(false);

  roleRef.current = user?.role;
  salonCodeRef.current = data.activeSalonCode;

  useEffect(() => {
    if (getNotificationPermissionState() !== "granted") return;
    void syncPushSubscription({
      salonCode: data.activeSalonCode,
      clientPhone: user?.phone || undefined,
    });
  }, [user?.openId, user?.role, user?.phone, data.activeSalonCode]);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(item => item.id !== id));
    const t = timersRef.current.get(id);
    if (t) {
      window.clearTimeout(t);
      timersRef.current.delete(id);
    }
  }, []);

  const presentNotification = useCallback(
    (raw: IncomingNotification, allowAlert: boolean) => {
      if (!raw || !raw.id || !raw.title) return;
      if (seenRef.current.has(raw.id)) return;

      const safeTarget = sanitizeSafeUrl(raw.targetUrl);
      const item: IncomingNotification = { ...raw, targetUrl: safeTarget };

      seenRef.current.add(item.id);
      writeSeenIds(seenRef.current);

      if (!isMatchingAudience(item, roleRef.current, salonCodeRef.current)) return;

      // Sync immediately into local demoStore + broadcast event for NotificationsBell
      addNotification({
        id: item.id,
        title: item.title,
        body: item.body,
        audience: item.audience,
        salonCode: item.salonCode,
        kind: item.kind,
        targetUrl: item.targetUrl,
        createdAt: item.createdAt,
      });
      window.dispatchEvent(new CustomEvent("nalia:notification", { detail: item }));

      if (!allowAlert) return;

      // Show WhatsApp-style floating banner
      setToasts(prev => {
        if (prev.some(t => t.id === item.id)) return prev;
        return [item, ...prev].slice(0, MAX_VISIBLE_TOASTS);
      });

      const timer = window.setTimeout(() => {
        dismissToast(item.id);
      }, 6500);
      timersRef.current.set(item.id, timer);

      // Subtle sound + vibration + native OS / Service Worker notification
      playNotificationChime();
      try {
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate([150, 80, 150]);
        }
      } catch {
        // ignore unsupported vibrate API
      }
      showBrowserNotification(item.title, item.body, item.targetUrl || "/", item.id);
    },
    [addNotification, dismissToast],
  );

  // Initial sync (never spam old history as toasts on very first visit)
  const syncHistory = useCallback(
    (alertOnNew: boolean) => {
      trpcClient.notifications.list
        .query()
        .then(items => {
          if (!Array.isArray(items)) return;
          const ordered = [...(items as IncomingNotification[])].reverse();
          const shouldAlert = alertOnNew && hasHydratedRef.current;
          for (const item of ordered) {
            // If brand-new session with empty seen cache, record history silently except very recent (< 90s)
            if (!shouldAlert) {
              const ageMs = Date.now() - new Date(item.createdAt).getTime();
              presentNotification(item, hasHydratedRef.current && ageMs >= 0 && ageMs < 90_000);
            } else {
              presentNotification(item, true);
            }
          }
          hasHydratedRef.current = true;
        })
        .catch(() => {
          hasHydratedRef.current = true;
        });
    },
    [presentNotification],
  );

  useEffect(() => {
    syncHistory(false);

    let closed = false;
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed || typeof window === "undefined" || typeof EventSource === "undefined") return;
      try {
        source = new EventSource("/api/notifications/stream");
        source.addEventListener("notification", (event) => {
          try {
            const payload = JSON.parse((event as MessageEvent<string>).data) as IncomingNotification;
            presentNotification(payload, true);
          } catch {
            // ignore malformed payload
          }
        });
        source.onopen = () => {
          if (hasHydratedRef.current) syncHistory(true);
        };
        source.onerror = () => {
          if (source) {
            source.close();
            source = null;
          }
          if (!closed && reconnectTimer === null) {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              connect();
            }, 5000);
          }
        };
      } catch {
        // SSE unsupported — fallback poll below handles delivery
      }
    };

    connect();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncHistory(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const pollTimer = window.setInterval(() => {
      syncHistory(true);
    }, 30_000);

    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(pollTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (source) source.close();
      for (const timer of timersRef.current.values()) {
        window.clearTimeout(timer);
      }
      timersRef.current.clear();
    };
  }, [presentNotification, syncHistory]);

  if (toasts.length === 0) return null;

  return (
    <div className="nalia-wa-toast-wrap" role="region" aria-live="polite" aria-label="Notifications en temps réel">
      {toasts.map(item => (
        <div
          key={item.id}
          className={`nalia-wa-toast ${item.kind === "booking_reminder" ? "is-reminder" : ""}`}
          role="alert"
          onClick={() => {
            dismissToast(item.id);
            if (item.targetUrl) {
              navigate(item.targetUrl);
            }
          }}
        >
          <img src="/brand/nalia-app-icon.png" alt="" className="nalia-wa-toast-icon" />
          <div className="nalia-wa-toast-body">
            <div className="nalia-wa-toast-meta">
              <span className="nalia-wa-toast-sender">
                NALIA {item.kind === "booking_reminder" ? "· Rappel RDV" : "· Message"}
              </span>
              <time className="nalia-wa-toast-time">
                {new Date(item.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
              </time>
            </div>
            <strong className="nalia-wa-toast-title">{item.title}</strong>
            <p className="nalia-wa-toast-text">{item.body}</p>
          </div>
          <button
            type="button"
            className="nalia-wa-toast-close"
            aria-label="Fermer la notification"
            onClick={(event) => {
              event.stopPropagation();
              dismissToast(item.id);
            }}
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
