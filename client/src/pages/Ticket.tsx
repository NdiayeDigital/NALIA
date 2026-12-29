import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import QRCode from "qrcode";
import { ArrowLeft, Bell, CalendarDays, Check, Download, MapPin, QrCode, Share2, Smartphone, TicketCheck, WifiOff } from "lucide-react";
import { DemoNote, Footer, Header } from "@/components/Site";
import { formatDate, formatMoney } from "@/lib/demoStore";
import { enablePushNotifications } from "@/lib/push";
import { trpc } from "@/lib/trpc";

type StoredTicket = {
  reference: string;
  token: string;
  salonCode: string;
  salonName: string;
  salonAddress: string;
  serviceName: string;
  duration: number;
  price: number;
  startsAt: string;
  endsAt: string;
  clientName: string;
  clientPhone: string;
  status: string;
  qrDataUrl?: string;
  savedAt: string;
};

const ticketKey = (reference: string, token: string) => `nalia-ticket:${reference}:${token}`;
const lastTicketKey = "nalia-last-ticket";

function readStoredTicket(reference: string, token: string): StoredTicket | null {
  try {
    const raw = localStorage.getItem(ticketKey(reference, token)) ?? localStorage.getItem(lastTicketKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTicket;
    if (parsed.reference !== reference) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveTicket(ticket: StoredTicket) {
  try {
    const raw = JSON.stringify(ticket);
    localStorage.setItem(ticketKey(ticket.reference, ticket.token), raw);
    localStorage.setItem(lastTicketKey, raw);
  } catch {
    // storage can be unavailable in private mode; the page still works online.
  }
}

export default function TicketPage() {
  const [, params] = useRoute("/ticket/:id");
  const reference = params?.id ?? "";
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const [offlineTicket, setOfflineTicket] = useState<StoredTicket | null>(() => readStoredTicket(reference, token));
  const bookingQuery = trpc.booking.byTicket.useQuery(
    { reference, token },
    { enabled: Boolean(reference && token), retry: false }
  );
  const booking = bookingQuery.data;
  const [qr, setQr] = useState(offlineTicket?.qrDataUrl ?? "");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setOfflineTicket(readStoredTicket(reference, token));
  }, [reference, token]);

  useEffect(() => {
    const source = booking ?? offlineTicket;
    if (!source) return;
    const url = `${window.location.origin}/ticket/${source.reference}?token=${encodeURIComponent(token)}`;
    QRCode.toDataURL(url, { width: 240, margin: 1, color: { dark: "#28231f", light: "#ffffff" } })
      .then((dataUrl) => {
        setQr(dataUrl);
        if (booking) {
          saveTicket({
            reference: booking.reference,
            token,
            salonCode: booking.salonCode,
            salonName: booking.salonName,
            salonAddress: booking.salonAddress,
            serviceName: booking.serviceName,
            duration: booking.duration,
            price: booking.price,
            startsAt: String(booking.startsAt),
            endsAt: String(booking.endsAt),
            clientName: booking.clientName,
            clientPhone: booking.clientPhone,
            status: booking.status,
            qrDataUrl: dataUrl,
            savedAt: new Date().toISOString(),
          });
        }
      })
      .catch(() => setQr(offlineTicket?.qrDataUrl ?? ""));
  }, [booking, offlineTicket, token]);

  const display = booking ?? (offlineTicket ? {
    ...offlineTicket,
    startsAt: new Date(offlineTicket.startsAt),
  } : null);

  if (bookingQuery.isLoading && !display) return <div className="page-frame"><Header/><main className="ticket-missing"><span className="eyebrow">Ticket</span><h1>Chargement de votre rendez-vous.</h1></main><Footer/></div>;
  if (!display) return <div className="page-frame"><Header/><main className="ticket-missing"><span className="eyebrow">Ticket</span><h1>Ce rendez-vous est introuvable.</h1><p>Le lien est incomplet, expiré ou ne correspond pas à ce ticket. Si vous aviez déjà ouvert ce ticket, il sera disponible hors connexion sur le même appareil.</p><Link className="button button-primary" href="/salon">Trouver un salon</Link></main><Footer/></div>;

  const start = new Date(display.startsAt);
  const dateLabel = start.toISOString().slice(0, 10);
  const timeLabel = start.toISOString().slice(11, 16);

  const share = async () => {
    const payload = { title: `Rendez-vous chez ${display.salonName}`, text: `Mon ticket ${display.reference} · ${formatDate(dateLabel)} à ${timeLabel}`, url: window.location.href };
    if (navigator.share) { try { await navigator.share(payload); } catch { /* user cancelled */ } }
    else { await navigator.clipboard?.writeText(window.location.href); setNotice("Lien sécurisé du ticket copié"); window.setTimeout(() => setNotice(""), 2200); }
  };

  const enableReminder = async () => {
    try {
      const result = await enablePushNotifications({ salonCode: display.salonCode, clientPhone: display.clientPhone });
      setNotice(result.enabled ? "Notifications activées sur cet appareil" : result.reason === "denied" ? "Autorisation notifications refusée" : "Notifications indisponibles sur cet appareil");
    } catch {
      setNotice("Impossible d'activer les notifications pour le moment");
    }
    window.setTimeout(() => setNotice(""), 2600);
  };

  const isOfflineCopy = !booking && Boolean(offlineTicket);
  return <div className="page-frame"><Header/><main className="ticket-page">
    <Link href={`/salon/${display.salonCode}`} className="back-link"><ArrowLeft size={15}/> Retour au salon</Link>
    <div className="ticket-confirmation">
      <span className="confirmed-icon"><Check size={19}/></span>
      <div>
        <span className="eyebrow">C&apos;est réservé</span>
        <h1>Votre rendez-vous est confirmé.</h1>
        <p>Gardez ce lien sécurisé à portée de main pour votre arrivée.</p>
        {isOfflineCopy && <p className="ticket-offline-note"><WifiOff size={14}/> Affichage hors connexion — dernière version enregistrée sur cet appareil.</p>}
      </div>
    </div>

    <div className="full-ticket">
      <div className="full-ticket-main">
        <div className="ticket-brand-row"><span className="small-brand"><img src="/brand/nalia-app-icon.png" alt="" className="small-brand-icon"/> NALIA</span><span className="confirmed-pill"><i/> {display.status === "confirmed" ? "Confirmé" : display.status === "checked_in" ? "Présenté" : display.status === "cancelled" ? "Annulé" : display.status}</span></div>
        <div className="ticket-shop"><span className="eyebrow">VOTRE SALON</span><h2>{display.salonName}</h2><p><MapPin size={14}/> {display.salonAddress}</p></div>
        <div className="full-ticket-separator"><span/><span/><span/></div>
        <div className="ticket-data-grid">
          <div><small>PRESTATION</small><b>{display.serviceName}</b><span>{display.duration} minutes</span></div>
          <div><small>DATE & HEURE</small><b>{formatDate(dateLabel)}</b><span><CalendarDays size={13}/>{timeLabel}</span></div>
          <div><small>CLIENTE / CLIENT</small><b>{display.clientName}</b><span>{display.clientPhone}</span></div>
          <div><small>À RÉGLER AU SALON</small><b>{formatMoney(display.price)}</b><span>Aucun paiement en ligne</span></div>
        </div>
        <div className="ticket-id-row"><span>RÉFÉRENCE</span><strong>{display.reference}</strong></div>
      </div>
      <div className="full-ticket-qr">
        <div className="qr-heading"><QrCode size={15}/> Votre ticket QR</div>
        {qr ? <img src={qr} alt={`QR code du ticket ${display.reference}`}/> : <div className="qr-loading">Génération du QR…</div>}
        <p>Présentez ce code à votre arrivée.</p>
        <span className="qr-id">{display.reference}</span>
        <span className="ticket-tear-label">À SCANNER AU SALON</span>
      </div>
    </div>

    <div className="ticket-actions">
      <button className="button button-primary" onClick={() => window.print()}><Download size={16}/> Enregistrer mon ticket</button>
      <button className="button button-secondary" onClick={share}><Share2 size={16}/> Partager</button>
      <button className="button button-secondary" onClick={enableReminder}><Bell size={16}/> Activer les rappels</button>
      <Link className="button button-quiet" href="/">Retour à l&apos;accueil</Link>
    </div>

    <div className="ticket-pwa-hint"><Smartphone size={15}/><span><b>Astuce :</b> installez NALIA depuis le navigateur pour retrouver ce ticket plus vite sur votre téléphone.</span></div>
    {notice && <div className="copy-notice"><TicketCheck size={15}/>{notice}</div>}
    <div className="ticket-demo"><DemoNote/></div>
  </main><Footer/></div>;
}
