import { useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { useDemo } from "@/lib/demoStore";

export const NALIA_REFRESH_EVENT = "nalia:refresh";

export default function BackgroundRefreshButton({
  className = "",
  label = false,
}: {
  className?: string;
  label?: boolean;
}) {
  const { refreshPublicSalons } = useDemo();
  const [refreshing, setRefreshing] = useState(false);
  const [done, setDone] = useState(false);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setDone(false);
    try {
      // Soft background refresh: preserves current route and in-memory session token.
      window.dispatchEvent(new CustomEvent(NALIA_REFRESH_EVENT));
      await Promise.allSettled([
        refreshPublicSalons(),
        typeof navigator !== "undefined" && navigator.serviceWorker
          ? navigator.serviceWorker.getRegistration().then(reg => reg?.update())
          : Promise.resolve(),
      ]);
      // Brief minimum spin so the user clearly sees the refresh ran.
      await new Promise(resolve => window.setTimeout(resolve, 350));
      setDone(true);
      window.setTimeout(() => setDone(false), 1400);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => { void handleRefresh(); }}
      disabled={refreshing}
      aria-label={refreshing ? "Actualisation en cours" : "Actualiser en arrière-plan"}
      title="Actualiser en arrière-plan"
      className={className || "button button-secondary button-small"}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        minWidth: label ? undefined : 36,
        minHeight: 36,
        padding: label ? "0 12px" : "0 9px",
        cursor: refreshing ? "wait" : "pointer",
      }}
    >
      {done && !refreshing ? (
        <Check size={15} aria-hidden="true" />
      ) : (
        <RefreshCw
          size={15}
          aria-hidden="true"
          className={refreshing ? "animate-spin" : ""}
        />
      )}
      {label && <span>{refreshing ? "Actualisation…" : done ? "À jour" : "Actualiser"}</span>}
    </button>
  );
}
