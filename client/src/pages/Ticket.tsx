import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import QRCode from "qrcode";
import { ArrowLeft, CalendarDays, Check, Download, MapPin, QrCode, Share2, TicketCheck } from "lucide-react";
import { DemoNote, Footer, Header } from "@/components/Site";
import { formatDate, formatMoney } from "@/lib/demoStore";
import { trpc } from "@/lib/trpc";

export default function TicketPage() {
  const [, params] = useRoute("/ticket/:id");
  const token = new URLSearchParams(window.location.search).get("token") ?? "";
  const bookingQuery = trpc.booking.byTicket.useQuery({ reference: params?.id ?? "", token }, { enabled: Boolean(params?.id && token), retry: false });
  const booking = bookingQuery.data;
  const [qr, setQr] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (booking) QRCode.toDataURL(`${window.location.origin}/ticket/${booking.reference}?token=${encodeURIComponent(token)}`, { width: 240, margin: 1, color: { dark: "#28231f", light: "#ffffff" } }).then(setQr).catch(() => setQr(""));
  }, [booking, token]);
  if (bookingQuery.isLoading) return <div className="page-frame"><Header/><main className="ticket-missing"><span className="eyebrow">Ticket</span><h1>Chargement de votre rendez-vous.</h1></main><Footer/></div>;
  if (!booking) return <div className="page-frame"><Header/><main className="ticket-missing"><span className="eyebrow">Ticket</span><h1>Ce rendez-vous est introuvable.</h1><p>Le lien est incomplet, expiré ou ne correspond pas à ce ticket.</p><Link className="button button-primary" href="/salon">Trouver un salon</Link></main><Footer/></div>;
  const share = async () => {
    const start = new Date(booking.startsAt);
    const payload = { title: `Rendez-vous chez ${booking.salonName}`, text: `Mon ticket ${booking.reference} · ${formatDate(start.toISOString().slice(0, 10))} à ${start.toISOString().slice(11, 16)}`, url: window.location.href };
    if (navigator.share) { try { await navigator.share(payload); } catch {} }
    else { await navigator.clipboard?.writeText(window.location.href); setNotice("Lien sécurisé du ticket copié"); }
  };
  const start = new Date(booking.startsAt);
  const dateLabel = start.toISOString().slice(0, 10);
  const timeLabel = start.toISOString().slice(11, 16);
  return <div className="page-frame"><Header/><main className="ticket-page"><Link href={`/salon/${booking.salonCode}`} className="back-link"><ArrowLeft size={15}/> Retour au salon</Link><div className="ticket-confirmation"><span className="confirmed-icon"><Check size={19}/></span><div><span className="eyebrow">C’est réservé</span><h1>Votre rendez-vous est confirmé.</h1><p>Gardez ce lien sécurisé à portée de main pour votre arrivée.</p></div></div><div className="full-ticket"><div className="full-ticket-main"><div className="ticket-brand-row"><span className="small-brand"><img src="/brand/nalia-app-icon.png" alt="" className="small-brand-icon"/> NALIA</span><span className="confirmed-pill"><i/> {booking.status === "confirmed" ? "Confirmé" : booking.status}</span></div><div className="ticket-shop"><span className="eyebrow">VOTRE SALON</span><h2>{booking.salonName}</h2><p><MapPin size={14}/> {booking.salonAddress}</p></div><div className="full-ticket-separator"><span/><span/><span/></div><div className="ticket-data-grid"><div><small>PRESTATION</small><b>{booking.serviceName}</b><span>{booking.duration} minutes</span></div><div><small>DATE & HEURE</small><b>{formatDate(dateLabel)}</b><span><CalendarDays size={13}/>{timeLabel}</span></div><div><small>CLIENTE / CLIENT</small><b>{booking.clientName}</b><span>{booking.clientPhone}</span></div><div><small>À RÉGLER AU SALON</small><b>{formatMoney(booking.price)}</b><span>Aucun paiement en ligne</span></div></div><div className="ticket-id-row"><span>RÉFÉRENCE</span><strong>{booking.reference}</strong></div></div><div className="full-ticket-qr"><div className="qr-heading"><QrCode size={15}/> Votre ticket QR</div>{qr ? <img src={qr} alt={`QR code du ticket ${booking.reference}`}/> : <div className="qr-loading">Génération du QR…</div>}<p>Présentez ce code à votre arrivée.</p><span className="qr-id">{booking.reference}</span><span className="ticket-tear-label">À SCANNER AU SALON</span></div></div><div className="ticket-actions"><button className="button button-primary" onClick={() => window.print()}><Download size={16}/> Enregistrer mon ticket</button><button className="button button-secondary" onClick={share}><Share2 size={16}/> Partager</button><Link className="button button-quiet" href="/">Retour à l’accueil</Link></div>{notice && <div className="copy-notice"><TicketCheck size={15}/>{notice}</div>}<div className="ticket-demo"><DemoNote/></div></main><Footer/></div>;
}
