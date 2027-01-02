import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowRight,
  QrCode,
  Search,
  Store,
  Ticket,
} from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { OfflineBanner } from "@/components/ScreenState";
import QrScannerModal, { extractSalonCodeFromQr } from "@/components/QrScannerModal";
import Onboarding from "@/pages/Onboarding";
import { useAuthSession } from "@/contexts/AuthContext";
import {
  getLastTicketUrl,
  isSalonPlan,
  LAST_TICKET_KEY,
  normalizeServiceCategory,
  useDemo,
} from "@/lib/demoStore";
import { formatDateFr, formatTimeFr } from "@/lib/locale";
import { hasCompletedOnboarding, readOnboardingChoice } from "@/lib/onboarding";
import { trpcClient } from "@/lib/trpcClient";

type SavedTicketPreview = {
  reference: string;
  token?: string;
  salonName: string;
  serviceName: string;
  startsAt: string;
  status?: string;
};

function readNextAppointment(): SavedTicketPreview | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LAST_TICKET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedTicketPreview;
    if (!parsed.reference || !parsed.salonName || parsed.status === "cancelled") return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function Home() {
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [searchingCode, setSearchingCode] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [, navigate] = useLocation();
  const { data, setData } = useDemo();
  const { isAuthenticated, user } = useAuthSession();

  const autostart =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("autostart") === "1";

  const onboardingRole = readOnboardingChoice();
  const shouldShowOnboarding =
    !autostart && !onboardingDismissed && !isAuthenticated && !hasCompletedOnboarding();

  const ticketUrl = getLastTicketUrl() ?? "/ticket";
  const nextAppt = useMemo(() => readNextAppointment(), []);
  const approvedSalons = useMemo(
    () => data.salons.filter(salon => salon.status === "approved"),
    [data.salons],
  );

  if (shouldShowOnboarding) {
    return <Onboarding onRoleSelected={() => setOnboardingDismissed(true)} />;
  }

  const findSalon = async (event: React.FormEvent) => {
    event.preventDefault();
    setCodeError("");
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) {
      navigate("/salon");
      return;
    }
    const found = approvedSalons.find(s => s.code.toUpperCase() === cleaned);
    if (found) {
      navigate(`/salon/${encodeURIComponent(found.code)}`);
      return;
    }
    setSearchingCode(true);
    try {
      const remote = await trpcClient.publicSalon.byCode.query({ code: cleaned });
      setData(prev => {
        const existing = prev.salons.find(s => s.code.toUpperCase() === remote.code.toUpperCase());
        const merged = {
          id: existing?.id ?? `salon-${remote.id}`,
          dbId: remote.id,
          name: remote.name,
          code: remote.code,
          city: remote.city,
          address: remote.address,
          phone: remote.phone,
          ownerOpenId: existing?.ownerOpenId,
          status: "approved" as const,
          submittedAt: existing?.submittedAt ?? new Date().toISOString().slice(0, 10),
          subscriptionExpiresAt: existing?.subscriptionExpiresAt,
          description: remote.description || existing?.description || "",
          plan: isSalonPlan(remote.plan) ? remote.plan : (existing?.plan ?? "free"),
          portfolioCategories: existing?.portfolioCategories ?? [],
          portfolioPhotos: existing?.portfolioPhotos ?? [],
          logoUrl: existing?.logoUrl,
          services: remote.services.map(srv => ({
            id: String(srv.id),
            name: srv.name,
            description: srv.description || "Prestation réalisée sur rendez-vous.",
            duration: srv.duration,
            price: srv.price,
            category: normalizeServiceCategory(srv.category),
            active: true,
          })),
        };
        const others = prev.salons.filter(s => s.code.toUpperCase() !== remote.code.toUpperCase());
        return { ...prev, salons: [merged, ...others] };
      });
      navigate(`/salon/${encodeURIComponent(remote.code)}`);
    } catch {
      try {
        const status = await trpcClient.publicSalon.checkStatus.query({ code: cleaned });
        if (status.state === "pending") {
          setCodeError(`Le salon « ${status.name || cleaned} » est en attente de validation.`);
        } else if (status.state === "unavailable") {
          setCodeError(`Le salon « ${cleaned} » est temporairement indisponible.`);
        } else {
          setCodeError(`Code « ${cleaned} » introuvable. Vérifiez le code ou scannez le QR.`);
        }
      } catch {
        setCodeError(`Code « ${cleaned} » introuvable. Vérifiez votre connexion.`);
      }
    } finally {
      setSearchingCode(false);
    }
  };

  const handleQrDetected = (raw: string) => {
    const parsed = extractSalonCodeFromQr(raw);
    setScannerOpen(false);
    if (parsed) navigate(`/salon/${encodeURIComponent(parsed)}`);
  };

  const isSalonAccount = isAuthenticated && user?.accountType === "salon";

  return (
    <div className="page-frame">
      <Header />
      <main className="client-scanner-shell">
        <OfflineBanner />

        <section className="client-scanner-card" aria-labelledby="scanner-home-title">
          <div className="client-scanner-head">
            <span className="eyebrow">SCANNER QR</span>
            <h1 id="scanner-home-title">Scannez le QR du salon</h1>
            <p>Ticket confirmé aussitôt, sans compte.</p>
          </div>

          <button
            type="button"
            className="button button-primary button-wide client-scanner-primary nalia-touch-btn"
            onClick={() => setScannerOpen(true)}
          >
            <QrCode size={22} aria-hidden="true" />
            <span>Scanner le QR</span>
          </button>

          <div className="client-scanner-divider" aria-hidden="true">
            <span>ou entrez le code</span>
          </div>

          <form className="code-search home-code-input" onSubmit={findSalon}>
            <input
              value={code}
              onChange={e => {
                setCode(e.target.value);
                if (codeError) setCodeError("");
              }}
              placeholder="Code du salon (ex. NL-4821)"
              aria-label="Code du salon"
              autoCapitalize="characters"
              autoComplete="off"
            />
            <button type="submit" disabled={searchingCode} aria-label="Ouvrir le salon">
              <ArrowRight size={19} aria-hidden="true" />
            </button>
          </form>

          {codeError && (
            <p className="nalia-error-box" role="alert">
              {codeError}
            </p>
          )}

          <div className="client-scanner-shortcuts">
            {nextAppt && (
              <Link href={ticketUrl} className="client-scanner-link-row">
                <Ticket size={18} aria-hidden="true" />
                <span>
                  <b>Mon dernier ticket</b>
                  <small className="nalia-tabular">
                    {nextAppt.salonName} · {formatDateFr(nextAppt.startsAt)} à {formatTimeFr(nextAppt.startsAt)}
                  </small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}

            <Link href="/salon" className="client-scanner-link-row">
              <Search size={18} aria-hidden="true" />
              <span>
                <b>Explorer les salons</b>
                <small>Par ville, nom ou code</small>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>

            {(isSalonAccount || onboardingRole === "salon") && (
              <Link href="/gestion" className="client-scanner-link-row">
                <Store size={18} aria-hidden="true" />
                <span>
                  <b>Ouvrir mon espace salon</b>
                  <small>Dashboard, planning, offres et carte QR</small>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
        </section>
      </main>
      <Footer />

      {scannerOpen && (
        <QrScannerModal
          title="Scanner le QR du salon"
          subtitle="Scannez l’affiche du salon ou entrez son code."
          placeholder="Ex. NL-4821"
          onDetected={handleQrDetected}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
