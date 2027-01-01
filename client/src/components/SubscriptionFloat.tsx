import { useState } from "react";
import { useLocation } from "wouter";
import { ArrowRight, ChevronUp, Crown, Minimize2, Sparkles } from "lucide-react";
import { formatMoney, PLAN_DETAILS, useDemo } from "@/lib/demoStore";

type SubscriptionFloatProps = {
  /** Force display inside /gestion for free-plan salons */
  forceVisible?: boolean;
  /** Custom click action (e.g. open inline upgrade modal in Dashboard) */
  onUpgradeClick?: () => void;
  /** Plan label when known */
  planName?: string;
};

export default function SubscriptionFloat({
  forceVisible = false,
  onUpgradeClick,
  planName,
}: SubscriptionFloatProps) {
  const { data } = useDemo();
  const [location, navigate] = useLocation();
  const [minimized, setMinimized] = useState(false);

  const path = location.split("?")[0] || "/";
  // Keep salon billing prompts strictly inside /gestion (never clutter client browsing pages)
  if (!forceVisible && !path.startsWith("/gestion")) return null;
  if (!forceVisible && path.startsWith("/gestion")) return null;

  const activeSalon = data.activeSalonCode
    ? data.salons.find(s => s.code === data.activeSalonCode)
    : data.salons[0];

  const isPaidSalon = activeSalon ? activeSalon.plan !== "free" : false;
  if (!forceVisible && isPaidSalon) return null;

  const handleAction = () => {
    if (onUpgradeClick) {
      onUpgradeClick();
      return;
    }
    if (activeSalon) {
      navigate("/gestion?upgrade=1");
      return;
    }
    navigate("/inscrire?plan=annual#salon-registration-form");
  };

  if (minimized) {
    return (
      <div className="sub-float-wrap sub-float-minimized" role="region" aria-label="Offre d’abonnement">
        <button
          type="button"
          className="sub-float-pill"
          onClick={() => setMinimized(false)}
          aria-expanded="false"
        >
          <Crown size={14} />
          <span>1 mois gratuit · Activer un pack</span>
          <ChevronUp size={14} />
        </button>
      </div>
    );
  }

  return (
    <aside className="sub-float-wrap" role="region" aria-label="Passer à un abonnement payant">
      <div className="sub-float-card">
        <div className="sub-float-head">
          <span className="sub-float-badge">
            <Sparkles size={12} /> {planName ? `Essai · ${planName}` : "1 mois gratuit d’essai"}
          </span>
          <button
            type="button"
            className="sub-float-min"
            onClick={() => setMinimized(true)}
            aria-label="Réduire le bandeau d’abonnement"
            title="Réduire"
          >
            <Minimize2 size={14} />
          </button>
        </div>
        <div className="sub-float-body">
          <div>
            <strong>Débloquez tout NALIA sans limite</strong>
            <p>
              Clients illimités et 10 gérantes avec la formule annuelle à{" "}
              <b>{formatMoney(PLAN_DETAILS.annual.price)}/an</b> ou mensuelle à{" "}
              <b>{formatMoney(PLAN_DETAILS.monthly.price)}/mois</b>.
            </p>
          </div>
          <button
            type="button"
            className="button button-primary button-small sub-float-cta"
            onClick={handleAction}
          >
            Payer l’abonnement <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </aside>
  );
}
