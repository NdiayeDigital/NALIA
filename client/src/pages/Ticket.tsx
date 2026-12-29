import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import QRCode from "qrcode";
import { ArrowLeft, Bell, CalendarDays, Check, Download, MapPin, MessageCircle, QrCode, Share2, TicketCheck } from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { formatDate, formatMoney } from "@/lib/demoStore";
import { enablePushNotifications } from "@/lib/push";
import { trpc } from "@/lib/trpc";

export default function TicketPage() {
  const [, params] = useRoute("/ticket/:id");
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const bookingQuery = trpc.booking.byTicket.useQuery(
    { reference: params?.id ?? "", token },
    { enabled: Boolean(params?.id && token), retry: false },
  );
  const booking = bookingQuery.data;
  const [qr, setQr] = useState("");
  const [notice, setNotice] = useState("");
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (booking) {
      QRCode.toDataURL(`${window.location.origin}/ticket/${booking.reference}?token=${encodeURIComponent(token)}`, {
        width: 240,
        margin: 1,
        color: { dark: "#28231f", light: "#ffffff" },
      })
        .then(setQr)
        .catch(() => setQr(""));
    }
  }, [booking, token]);

  if (bookingQuery.isLoading) return <div className="page-frame"><Header/><main className="ticket-missing"><span className="eyebrow">Ticket</span><h1>Chargement de votre rendez-vous.</h1></main><Footer/></div>;
  if (!booking) return <div className="page-frame"><Header/><main className="ticket-missing"><span className="eyebrow">Ticket</span><h1>Ce rendez-vous est introuvable.</h1><p>Le lien est incomplet, expiré ou ne correspond pas à ce ticket.</p><Link className="button button-primary" href="/salon">Trouver un salon</Link></main><Footer/></div>;

  const start = new Date(booking.startsAt);
  const dateLabel = start.toISOString().slice(0, 10);
  const timeLabel = start.toISOString().slice(11, 16);

  const share = async () => {
    const payload = {
      title: `Rendez-vous chez ${booking.salonName}`,
      text: `Mon ticket ${booking.reference} · ${formatDate(dateLabel)} à ${timeLabel}`,
      url: window.location.href,
    };
    if (navigator.share) { try { await navigator.share(payload); } catch {} }
    else { await navigator.clipboard?.writeText(window.location.href); setNotice("Lien sécurisé du ticket copié"); }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    `Mon rendez-vous NALIA chez ${booking.salonName}\nPrestation : ${booking.serviceName}\nDate : ${formatDate(dateLabel)} à ${timeLabel}\nRéférence : ${booking.reference}\nTicket : ${window.location.href}`,
  )}`;

  const activateAlerts = async () => {
    setPushBusy(true);
    try {
      const result = await enablePushNotifications({ bookingReference: booking.reference, ticketToken: token });
      setNotice(
        result.enabled
          ? "Alertes activées pour ce rendez-vous"
          : result.reason === "denied"
            ? "Permission de notification refusée"
            : "Notifications indisponibles sur cet appareil",
      );
    } catch {
      setNotice("Impossible d’activer les notifications pour le moment");
    } finally {
      setPushBusy(false);
    }
  };

  return <div className="page-frame"><Header/><main className="ticket-page"><Link href={`/salon/${booking.salonCode}`} className="back-link"><ArrowLeft size={15}/> Retour au salon</Link><div className="ticket-confirmation"><span className="confirmed-icon"><Check size={19}/></span><div><span className="eyebrow">C’est réservé</span><h1>Votre rendez-vous est confirmé.</h1><p>Gardez ce lien sécurisé à portée de main pour votre arrivée.</p></div></div><div className="full-ticket"><div className="full-ticket-main"><div className="ticket-brand-row"><span className="small-brand"><img src="/brand/nalia-app-icon.png" alt="" className="small-brand-icon"/> NALIA</span><span className="confirmed-pill"><i/> {booking.status === "confirmed" ? "Confirmé" : booking.status === "checked_in" ? "Présent·e" : "Annulé"}</span></div><div className="ticket-shop"><span className="eyebrow">VOTRE SALON</span><h2>{booking.salonName}</h2><p><MapPin size={14}/> {booking.salonAddress}</p></div><div className="full-ticket-separator"><span/><span/><span/></div><div className="ticket-data-grid"><div><small>PRESTATION</small><b>{booking.serviceName}</b><span>{booking.duration} minutes</span></div><div><small>DATE & HEURE</small><b>{formatDate(dateLabel)}</b><span><CalendarDays size={13}/>{timeLabel}</span></div><div><small>CLIENTE / CLIENT</small><b>{booking.clientName}</b><span>{booking.clientPhone}</span></div><div><small>À RÉGLER AU SALON</small><b>{formatMoney(booking.price)}</b><span>Aucun paiement en ligne</span></div></div><div className="ticket-id-row"><span>RÉFÉRENCE</span><strong>{booking.reference}</strong></div></div><div className="full-ticket-qr"><div className="qr-heading"><QrCode size={15}/> Votre ticket QR</div>{qr ? <img src={qr} alt={`QR code du ticket ${booking.reference}`}/> : <div className="qr-loading">Génération du QR…</div>}<p>Présentez ce code à votre arrivée.</p><span className="qr-id">{booking.reference}</span><span className="ticket-tear-label">À SCANNER AU SALON</span></div></div><div className="ticket-actions" style={{ flexWrap: "wrap" }}><button className="button button-primary" onClick={() => window.print()}><Download size={16}/> Enregistrer mon ticket</button><a className="button button-secondary" href={whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle size={16}/> Envoyer sur WhatsApp</a><button className="button button-secondary" onClick={activateAlerts} disabled={pushBusy}><Bell size={16}/> {pushBusy ? "Activation…" : "M’alerter"}</button><button className="button button-secondary" onClick={share}><Share2 size={16}/> Partager</button><Link className="button button-quiet" href="/">Retour à l’accueil</Link></div>{notice && <div className="copy-notice"><TicketCheck size={15}/>{notice}</div>}</main><Footer/></div>;
}
