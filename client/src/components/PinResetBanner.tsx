import { useState } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, ShieldAlert } from "lucide-react";
import { useAuthSession } from "@/contexts/AuthContext";

export default function PinResetBanner() {
  const { user, changeOwnPin } = useAuthSession();
  const [newPin, setNewPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <div
        role="status"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "14px 16px",
          borderRadius: 14,
          background: "rgba(127, 155, 112, 0.14)",
          border: "1px solid rgba(127, 155, 112, 0.4)",
          color: "#2f4a24",
          marginBottom: 18,
          fontSize: 14,
        }}
      >
        <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
        <span>Votre nouveau code PIN à 6 chiffres est enregistré. Vous pouvez l’utiliser dès votre prochaine connexion.</span>
      </div>
    );
  }

  if (!user?.mustChangePin) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const clean = newPin.replace(/\D/g, "");
    if (clean.length !== 6) {
      setError("Choisissez un code PIN de 6 chiffres exactement.");
      return;
    }
    setBusy(true);
    try {
      await changeOwnPin(clean);
      setNewPin("");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de modifier votre code PIN.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      role="alert"
      aria-label="Changement de code PIN requis"
      style={{
        padding: "18px 20px",
        borderRadius: 16,
        background: "linear-gradient(135deg, rgba(169, 92, 68, 0.12), rgba(74, 34, 53, 0.08))",
        border: "1.5px solid rgba(169, 92, 68, 0.45)",
        marginBottom: 20,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
        <span
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: "rgba(169, 92, 68, 0.18)",
            color: "#8c3d27",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <ShieldAlert size={19} />
        </span>
        <div>
          <strong style={{ display: "block", fontSize: 15, color: "#3b1c2a", marginBottom: 2 }}>
            Votre code PIN a été réinitialisé par l’administrateur
          </strong>
          <p style={{ margin: 0, fontSize: 13.5, opacity: 0.85 }}>
            Par sécurité, choisissez maintenant votre nouveau code PIN personnel à 6 chiffres.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          alignItems: "center",
        }}
      >
        <div style={{ position: "relative", display: "flex", alignItems: "center", flex: "1 1 200px", maxWidth: 260 }}>
          <input
            required
            type={showPin ? "text" : "password"}
            inputMode="numeric"
            autoComplete="new-password"
            pattern="\d{6}"
            maxLength={6}
            placeholder="Nouveau PIN (6 chiffres)"
            aria-label="Nouveau code PIN à 6 chiffres"
            className="otp-digit-input"
            style={{ width: "100%", paddingRight: 42, margin: 0 }}
            value={newPin}
            onChange={e => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
          <button
            type="button"
            onClick={() => setShowPin(prev => !prev)}
            aria-label={showPin ? "Masquer le code PIN" : "Afficher le code PIN"}
            style={{
              position: "absolute",
              right: 8,
              background: "transparent",
              border: 0,
              cursor: "pointer",
              padding: 4,
              display: "inline-flex",
              color: "inherit",
              opacity: 0.7,
            }}
          >
            {showPin ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>

        <button
          type="submit"
          className="button button-primary button-small nalia-touch-btn"
          disabled={busy || newPin.length !== 6}
        >
          <KeyRound size={15} />
          {busy ? "Enregistrement…" : "Changer mon code PIN"}
        </button>
      </form>

      {error && (
        <p className="form-message" role="alert" style={{ marginTop: 10, marginBottom: 0 }}>
          {error}
        </p>
      )}
    </section>
  );
}
