import { useEffect, useMemo, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { useDemo } from "@/lib/demoStore";
import { enableNotifications } from "@/lib/push";
import { trpcClient } from "@/lib/trpcClient";

type Props = {
  audience: "client" | "salon" | "admin";
  salonCode?: string;
};

type ServerNotif = {
  id: string;
  title: string;
  body: string;
  audience: "all" | "salons" | "clients" | "salon";
  salonCode?: string;
  kind: "announcement" | "booking_reminder" | "system";
  createdAt: string;
  targetUrl?: string;
};

export default function NotificationsBell({ audience, salonCode }: Props) {
  const { data, markAllNotificationsRead } = useDemo();
  const [open, setOpen] = useState(false);
  const [permMessage, setPermMessage] = useState("");
  const [serverNotifs, setServerNotifs] = useState<ServerNotif[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem("nalia-read-notifs");
      return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    let active = true;
    const load = () => {
      trpcClient.notifications.list
        .query()
        .then(items => {
          if (active && Array.isArray(items)) setServerNotifs(items as ServerNotif[]);
        })
        .catch(() => {
          // Offline or static-only mode: keep local notifications
        });
    };
    load();
    const timer = window.setInterval(load, 45_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const visible = useMemo(() => {
    const merged = [...data.notifications];
    const seen = new Set(merged.map(item => `${item.id}|${item.title}|${item.body}`));
    for (const s of serverNotifs) {
      const key = `${s.id}|${s.title}|${s.body}`;
      if (seen.has(key)) continue;
      if (merged.some(local => local.title === s.title && local.body === s.body)) continue;
      seen.add(key);
      merged.push({ ...s, read: readIds.has(s.id) });
    }
    return merged
      .filter(item => {
        if (audience === "admin") return true;
        if (item.audience === "all") return true;
        if (audience === "salon") {
          if (item.audience === "salons") return true;
          if (item.audience === "salon" && (!item.salonCode || item.salonCode === salonCode)) return true;
        }
        if (audience === "client" && item.audience === "clients") return true;
        return false;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [data.notifications, serverNotifs, readIds, audience, salonCode]);

  const unreadCount = visible.filter(item => !item.read).length;

  const markVisibleRead = () => {
    markAllNotificationsRead();
    const next = new Set(readIds);
    for (const item of serverNotifs) next.add(item.id);
    setReadIds(next);
    try {
      localStorage.setItem("nalia-read-notifs", JSON.stringify(Array.from(next).slice(-100)));
    } catch {
      // ignore storage quota errors
    }
  };

  const activateAlerts = async () => {
    const result = await enableNotifications();
    setPermMessage(
      result.reason === "denied"
        ? "Notifications intégrées actives (alertes navigateur bloquées)."
        : "Notifications et rappels activés sur cet appareil.",
    );
    window.setTimeout(() => setPermMessage(""), 3200);
  };

  return (
    <div className="notif-wrapper">
      <button
        type="button"
        className="notif-bell-btn"
        aria-label="Notifications"
        onClick={() => {
          setOpen(prev => !prev);
          if (!open && unreadCount > 0) markVisibleRead();
        }}
      >
        <Bell size={17} />
        {unreadCount > 0 && <span className="notif-badge">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>

      {open && (
        <div className="notif-popover" role="dialog" aria-label="Centre de notifications">
          <div className="notif-popover-head">
            <b>Notifications</b>
            <button type="button" onClick={() => setOpen(false)} aria-label="Fermer"><X size={15} /></button>
          </div>

          <button type="button" className="notif-enable-btn" onClick={activateAlerts}>
            <Check size={13} /> Activer les rappels sur cet appareil
          </button>
          {permMessage && <p className="notif-perm-msg">{permMessage}</p>}

          <div className="notif-list">
            {visible.length === 0 ? (
              <p className="notif-empty">Aucune notification pour le moment.</p>
            ) : (
              visible.slice(0, 12).map(item => (
                <article key={item.id} className={`notif-item notif-${item.kind}`}>
                  <div className="notif-item-top">
                    <b>{item.title}</b>
                    <span>{new Date(item.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <p>{item.body}</p>
                </article>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
