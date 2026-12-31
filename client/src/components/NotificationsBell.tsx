import { useMemo, useState } from "react";
import { Bell, Check, X } from "lucide-react";
import { useDemo } from "@/lib/demoStore";
import { enableNotifications } from "@/lib/push";

type Props = {
  audience: "client" | "salon" | "admin";
  salonCode?: string;
};

export default function NotificationsBell({ audience, salonCode }: Props) {
  const { data, markAllNotificationsRead } = useDemo();
  const [open, setOpen] = useState(false);
  const [permMessage, setPermMessage] = useState("");

  const visible = useMemo(() => {
    return data.notifications.filter(item => {
      if (audience === "admin") return true;
      if (item.audience === "all") return true;
      if (audience === "salon") {
        if (item.audience === "salons") return true;
        if (item.audience === "salon" && (!item.salonCode || item.salonCode === salonCode)) return true;
      }
      if (audience === "client" && item.audience === "clients") return true;
      return false;
    });
  }, [data.notifications, audience, salonCode]);

  const unreadCount = visible.filter(item => !item.read).length;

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
          if (!open && unreadCount > 0) markAllNotificationsRead();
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
