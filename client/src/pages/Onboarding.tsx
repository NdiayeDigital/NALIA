import { useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, ArrowRight, QrCode, Store } from "lucide-react";
import {
  destinationForOnboardingRole,
  saveOnboardingChoice,
  type OnboardingRole,
} from "@/lib/onboarding";

type OnboardingProps = {
  initialStep?: "welcome" | "role";
  onRoleSelected?: (role: OnboardingRole) => void;
};

export default function Onboarding({ initialStep = "welcome", onRoleSelected }: OnboardingProps) {
  const [, navigate] = useLocation();
  const [step, setStep] = useState<"welcome" | "role">(initialStep);

  const chooseRole = (role: OnboardingRole) => {
    saveOnboardingChoice(role);
    onRoleSelected?.(role);
    navigate(destinationForOnboardingRole(role));
  };

  if (step === "welcome") {
    return (
      <main className="nalia-onboard-shell" aria-label="Bienvenue sur NALIA">
        <section className="nalia-onboard-welcome-card">
          <div className="nalia-onboard-media">
            <img
              src="/editorial/hero-salon.jpg"
              alt="Intérieur chaleureux et lumineux d’un salon de beauté"
              fetchPriority="high"
              decoding="async"
            />
            <div className="nalia-onboard-scrim" aria-hidden="true" />
            <div className="nalia-onboard-brand-bar">
              <img
                src="/brand/nalia-wordmark.png"
                alt="NALIA"
                className="nalia-onboard-logo"
              />
            </div>
            <div className="nalia-onboard-copy">
              <h1>
                Le bon salon.
                <br />
                <em>Le bon créneau.</em>
              </h1>
              <p>
                Scannez le QR ou entrez le code du salon. Ticket confirmé aussitôt, sans compte.
              </p>
              <button
                type="button"
                className="button button-light button-wide nalia-onboard-cta nalia-touch-btn"
                onClick={() => setStep("role")}
              >
                <span>Commencer</span>
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="nalia-onboard-shell nalia-onboard-role-bg" aria-label="Choix de votre profil">
      <section className="nalia-onboard-role-card">
        <div className="nalia-onboard-role-head">
          <button
            type="button"
            className="nalia-onboard-back"
            onClick={() => setStep("welcome")}
            aria-label="Revenir à l’écran de bienvenue"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <img
            src="/brand/nalia-wordmark.png"
            alt="NALIA"
            className="nalia-onboard-role-logo"
          />
          <span className="nalia-onboard-spacer" aria-hidden="true" />
        </div>

        <div className="nalia-onboard-role-intro">
          <h1>Quel est votre espace&nbsp;?</h1>
          <p>Choisissez une seule fois. Vous pourrez changer plus tard depuis votre profil.</p>
        </div>

        <div className="nalia-role-grid">
          <button
            type="button"
            className="nalia-role-option nalia-role-option-client"
            onClick={() => chooseRole("client")}
          >
            <span className="nalia-role-icon" aria-hidden="true">
              <QrCode size={26} />
            </span>
            <span className="nalia-role-text">
              <strong>Je suis cliente</strong>
              <small>Scanner un QR code, réserver et retrouver mon ticket</small>
            </span>
            <ArrowRight size={18} className="nalia-role-arrow" aria-hidden="true" />
          </button>

          <button
            type="button"
            className="nalia-role-option nalia-role-option-salon"
            onClick={() => chooseRole("salon")}
          >
            <span className="nalia-role-icon" aria-hidden="true">
              <Store size={26} />
            </span>
            <span className="nalia-role-text">
              <strong>Je suis un salon</strong>
              <small>Gérer mes rendez-vous, mon QR code et mes clientes</small>
            </span>
            <ArrowRight size={18} className="nalia-role-arrow" aria-hidden="true" />
          </button>
        </div>
      </section>
    </main>
  );
}
