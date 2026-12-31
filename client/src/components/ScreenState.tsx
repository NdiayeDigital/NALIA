import { useEffect, useState, type ReactNode } from "react";
import { AlertCircle, Inbox, RefreshCw, WifiOff } from "lucide-react";

/**
 * Reactive network status hook for offline-first mobile UX.
 */
export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return isOnline;
}

/**
 * Compact WCAG-AA offline banner that explains what still works and what to do next.
 */
export function OfflineBanner({
  message = "Vous êtes hors ligne. Vos tickets enregistrés restent lisibles. Reconnectez-vous pour réserver un nouveau créneau.",
}: {
  message?: string;
}) {
  const isOnline = useNetworkStatus();
  if (isOnline) return null;

  return (
    <div className="nalia-offline-banner" role="status" aria-live="polite">
      <WifiOff size={18} aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export type ScreenStateKind = "loading" | "empty" | "error" | "offline";

export function ScreenStatePanel({
  kind,
  title,
  message,
  actionLabel,
  onAction,
  actionHref,
  secondaryAction,
}: {
  kind: ScreenStateKind;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
  secondaryAction?: ReactNode;
}) {
  if (kind === "loading") {
    return (
      <div className="nalia-state-panel nalia-state-loading" role="status" aria-live="polite" aria-busy="true">
        <div className="nalia-skeleton-line nalia-skeleton-kicker" />
        <div className="nalia-skeleton-line nalia-skeleton-title" />
        <div className="nalia-skeleton-line nalia-skeleton-body" />
        <div className="nalia-skeleton-grid" aria-hidden="true">
          <div className="nalia-skeleton-card" />
          <div className="nalia-skeleton-card" />
          <div className="nalia-skeleton-card" />
        </div>
        <p className="sr-only">{title} — {message}</p>
      </div>
    );
  }

  const Icon =
    kind === "offline" ? WifiOff : kind === "error" ? AlertCircle : Inbox;

  return (
    <div
      className={`nalia-state-panel nalia-state-${kind}`}
      role={kind === "error" ? "alert" : "status"}
      aria-live={kind === "error" ? "assertive" : "polite"}
    >
      <span className="nalia-state-icon" aria-hidden="true">
        <Icon size={24} />
      </span>
      <h2 className="nalia-state-title">{title}</h2>
      <p className="nalia-state-message">{message}</p>
      <div className="nalia-state-actions">
        {actionLabel && onAction && (
          <button
            type="button"
            className="button button-primary nalia-touch-btn"
            onClick={onAction}
          >
            {kind === "error" || kind === "offline" ? <RefreshCw size={17} aria-hidden="true" /> : null}
            <span>{actionLabel}</span>
          </button>
        )}
        {actionLabel && actionHref && !onAction && (
          <a href={actionHref} className="button button-primary nalia-touch-btn">
            {actionLabel}
          </a>
        )}
        {secondaryAction}
      </div>
    </div>
  );
}
