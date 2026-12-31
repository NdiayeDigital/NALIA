import { useEffect, useMemo, useState } from "react";
import { Link, useRoute } from "wouter";
import QRCode from "qrcode";
import { ArrowLeft, Bell, CalendarDays, CalendarPlus, Check, Download, MapPin, QrCode, Search, Share2, Smartphone, TicketCheck, User, WifiOff } from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { formatDate, formatDuration, formatMoney, LAST_TICKET_KEY, useDemo } from "@/lib/demoStore";
import { enableNotifications } from "@/lib/push";

type StoredTicket = {
  reference: string;
  token?: string;
  salonCode: string;
  salonName: string;
  salonAddress: string;
  serviceName: string;
  duration: number;
  price: number;
  stylist?: string;
  startsAt: string;
  endsAt: string;
  clientName: string;
  clientPhone: string;
  status: string;
  qrDataUrl?: string;
  savedAt: string;
};

function readLastStoredTicket(reference?: string): StoredTicket | null {
  try {
    const raw = localStorage.getItem(LAST_TICKET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTicket;
    if (reference && parsed.reference !== reference) return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function TicketPage() {
  const [, params] = useRoute("/ticket/:id");
  const routeRef = params?.id ? decodeURIComponent(params.id) : "";
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const { data } = useDemo();

  const [stored, setStored] = useState<StoredTicket | null>(() => readLastStoredTicket(routeRef || undefined));
  const [qr, setQr] = useState(stored?.qrDataUrl ?? "");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setStored(readLastStoredTicket(routeRef || undefined));
  }, [routeRef]);

  const bookingFromStore = useMemo(() => {
    const targetRef = routeRef || stored?.reference;
    if (!targetRef) return null;
    return data.bookings.find(b => b.id.toUpperCase() === targetRef.toUpperCase()) ?? null;
  }, [data.bookings, routeRef, stored?.reference]);

  const display = useMemo(() => {
    if (bookingFromStore) {
      const salon = data.salons.find(s => s.code === bookingFromStore.salonCode);
      return {
        reference: bookingFromStore.id,
        token: token || bookingFromStore.ticketToken,
        salonCode: bookingFromStore.salonCode,
        salonName: bookingFromStore.salonName,
        salonAddress: salon?.address || salon?.city || "",
        serviceName: bookingFromStore.serviceName,
        duration: bookingFromStore.duration,
        price: bookingFromStore.price,
        stylist: bookingFromStore.stylist,
        dateLabel: bookingFromStore.date,
        timeLabel: bookingFromStore.time,
        clientName: bookingFromStore.clientName,
        clientPhone: bookingFromStore.clientPhone,
        status: bookingFromStore.status,
        offlineOnly: false,
      };
    }
    if (stored) {
      const start = new Date(stored.startsAt);
      return {
        reference: stored.reference,
        token: token || stored.token || "",
        salonCode: stored.salonCode,
        salonName: stored.salonName,
        salonAddress: stored.salonAddress,
        serviceName: stored.serviceName,
        duration: stored.duration,
        price: stored.price,
        stylist: stored.stylist || "Équipe du salon",
        dateLabel: Number.isNaN(start.getTime()) ? new Date().toISOString().slice(0, 10) : start.toISOString().slice(0, 10),
        timeLabel: Number.isNaN(start.getTime()) ? "09:00" : start.toISOString().slice(11, 16),
        clientName: stored.clientName,
        clientPhone: stored.clientPhone,
        status: stored.status,
        offlineOnly: true,
      };
    }
    return null;
  }, [bookingFromStore, data.salons, stored, token]);

  useEffect(() => {
    if (!display) return;
    const url = `${window.location.origin}/ticket/${encodeURIComponent(display.reference)}${display.token ? `?token=${encodeURIComponent(display.token)}` : ""}`;
    QRCode.toDataURL(url, { width: 240, margin: 1, color: { dark: "#28231f", light: "#ffffff" } })
      .then(dataUrl => {
        setQr(dataUrl);
        try {
          localStorage.setItem(LAST_TICKET_KEY, JSON.stringify({
            reference: display.reference,
            token: display.token,
            salonCode: display.salonCode,
            salonName: display.salonName,
            salonAddress: display.salonAddress,
            serviceName: display.serviceName,
            duration: display.duration,
            price: display.price,
            stylist: display.stylist,
            startsAt: `${display.dateLabel}T${display.timeLabel}:00.000Z`,
            endsAt: new Date(new Date(`${display.dateLabel}T${display.timeLabel}:00.000Z`).getTime() + display.duration * 60_000).toISOString(),
            clientName: display.clientName,
            clientPhone: display.clientPhone,
            status: display.status,
            qrDataUrl: dataUrl,
            savedAt: new Date().toISOString(),
          }));
        } catch {
          // ignore
        }
      })
      .catch(() => setQr(stored?.qrDataUrl ?? ""));
  }, [display, stored?.qrDataUrl]);

  if (!display) {
    return (
      <div className="page-frame">
        <Header />
        <main className="ticket-missing">
          <div className="empty-mark"><QrCode size={26} /></div>
          <span className="eyebrow">Mon ticket</span>
          <h1>Aucun rendez-vous récent.</h1>
          <p>Dès que vous réservez dans un salon, votre ticket QR s’enregistre ici pour rester accessible même hors connexion.</p>
          <Link className="button button-primary" href="/salon"><Search size={16} /> Trouver un salon</Link>
        </main>
        <Footer />
      </div>
    );
  }

  const share = async () => {
    const payload = {
      title: `Rendez-vous chez ${display.salonName}`,
      text: `Mon ticket ${display.reference} · ${formatDate(display.dateLabel)} à ${display.timeLabel}`,
      url: window.location.href,
    };
    if (navigator.share) {
      try { await navigator.share(payload); } catch { /* cancelled */ }
    } else {
      await navigator.clipboard?.writeText(window.location.href);
      setNotice("Lien du ticket copié");
      window.setTimeout(() => setNotice(""), 2200);
    }
  };

  const enableReminder = async () => {
    const result = await enableNotifications();
    setNotice(result.reason === "denied" ? "Rappel activé dans l’application" : "Rappels activés sur cet appareil");
    window.setTimeout(() => setNotice(""), 2600);
  };

  return (
    <div className="page-frame">
      <Header />
      <main className="ticket-page">
        <Link href={`/salon/${display.salonCode}`} className="back-link"><ArrowLeft size={15} /> Retour au salon</Link>
        <div className="ticket-confirmation">
          <span className="confirmed-icon"><Check size={19} /></span>
          <div>
            <span className="eyebrow">C&apos;est réservé</span>
            <h1>Votre rendez-vous est confirmé.</h1>
            <p>Gardez ce ticket à portée de main pour votre arrivée.</p>
            {display.offlineOnly && (
              <p className="ticket-offline-note"><WifiOff size={14} /> Version hors connexion enregistrée sur cet appareil.</p>
            )}
          </div>
        </div>

        <div className="full-ticket">
          <div className="full-ticket-main">
            <div className="ticket-brand-row">
              <span className="small-brand"><img src="/brand/nalia-app-icon.png" alt="" className="small-brand-icon" /> NALIA</span>
              <span className="confirmed-pill"><i /> {display.status === "confirmed" ? "Confirmé" : display.status === "checked_in" ? "Présent·e" : "Annulé"}</span>
            </div>
            <div className="ticket-shop">
              <span className="eyebrow">VOTRE SALON</span>
              <h2>{display.salonName}</h2>
              <p><MapPin size={14} /> {display.salonAddress}</p>
            </div>
            <div className="full-ticket-separator"><span /><span /><span /></div>
            <div className="ticket-data-grid">
              <div><small>PRESTATION</small><b>{display.serviceName}</b><span>{formatDuration(display.duration)}</span></div>
              <div><small>DATE & HEURE</small><b>{formatDate(display.dateLabel)}</b><span><CalendarDays size={13} />{display.timeLabel}</span></div>
              <div><small>COIFFEUR / GÉRANT</small><b>{display.stylist}</b><span><User size={12} /> {display.clientName}</span></div>
              <div><small>À RÉGLER AU SALON</small><b>{formatMoney(display.price)}</b><span>Aucun paiement en ligne</span></div>
            </div>
            <div className="ticket-id-row"><span>RÉFÉRENCE</span><strong>{display.reference}</strong></div>
          </div>
          <div className="full-ticket-qr">
            <div className="qr-heading"><QrCode size={15} /> Votre ticket QR</div>
            {qr ? <img src={qr} alt={`QR code du ticket ${display.reference}`} /> : <div className="qr-loading">Génération du QR…</div>}
            <p>Présentez ce code à votre arrivée.</p>
            <span className="qr-id">{display.reference}</span>
            <span className="ticket-tear-label">À SCANNER AU SALON</span>
          </div>
        </div>

        <div className="ticket-actions">
          <button className="button button-primary" onClick={() => window.print()}><Download size={16} /> Enregistrer</button>
          <button
            className="button button-secondary"
            onClick={() => {
              const dtStartRaw = `${display.dateLabel.replace(/-/g, "")}T${display.timeLabel.replace(":", "")}00`;
              const startObj = new Date(`${display.dateLabel}T${display.timeLabel}:00`);
              const endObj = Number.isNaN(startObj.getTime())
                ? null
                : new Date(startObj.getTime() + display.duration * 60_000);
              const pad = (n: number) => String(n).padStart(2, "0");
              const dtEndRaw = endObj
                ? `${endObj.getFullYear()}${pad(endObj.getMonth() + 1)}${pad(endObj.getDate())}T${pad(endObj.getHours())}${pad(endObj.getMinutes())}00`
                : dtStartRaw;
              const ics = [
                "BEGIN:VCALENDAR",
                "VERSION:2.0",
                "PRODID:-//NALIA//Booking Ticket//FR",
                "BEGIN:VEVENT",
                `UID:${display.reference}@nalia.app`,
                `DTSTART:${dtStartRaw}`,
                `DTEND:${dtEndRaw}`,
                `SUMMARY:RDV ${display.serviceName} — ${display.salonName}`,
                `LOCATION:${display.salonAddress || display.salonName}`,
                `DESCRIPTION:Ticket NALIA ${display.reference} · ${display.stylist} · ${formatMoney(display.price)}`,
                "BEGIN:VALARM",
                "TRIGGER:-PT2H",
                "ACTION:DISPLAY",
                `DESCRIPTION:Rappel RDV ${display.salonName} dans 2 heures`,
                "END:VALARM",
                "END:VEVENT",
                "END:VCALENDAR",
              ].join("\r\n");
              const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = `nalia-rdv-${display.reference}.ics`;
              document.body.appendChild(link);
              link.click();
              link.remove();
              URL.revokeObjectURL(url);
              setNotice("Rappel calendrier (2 h avant) téléchargé !");
              window.setTimeout(() => setNotice(""), 2600);
            }}
          >
            <CalendarPlus size={16} /> Calendrier (-2 h)
          </button>
          <button className="button button-secondary" onClick={share}><Share2 size={16} /> Partager</button>
          <button className="button button-secondary" onClick={enableReminder}><Bell size={16} /> Notifications</button>
          <Link className="button button-quiet" href="/">Accueil</Link>
        </div>

        <div className="ticket-pwa-hint">
          <Smartphone size={15} />
          <span><b>Astuce :</b> votre dernier ticket reste accessible en 1 tap depuis l&apos;onglet <b>Mon ticket</b> en bas de l&apos;écran.</span>
        </div>
        {notice && <div className="copy-notice"><TicketCheck size={15} />{notice}</div>}
      </main>
      <Footer />
    </div>
  );
}
