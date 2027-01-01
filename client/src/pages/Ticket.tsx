import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import QRCode from "qrcode";
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  CalendarPlus,
  Check,
  Download,
  Lock,
  MapPin,
  MessageCircle,
  QrCode,
  Share2,
  ShieldCheck,
  Smartphone,
  TicketCheck,
  User,
  WifiOff,
  X,
} from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { OfflineBanner, ScreenStatePanel, useNetworkStatus } from "@/components/ScreenState";
import { useAuthSession } from "@/contexts/AuthContext";
import { getCandidateSlotsForDay, isSlotBlocked } from "@/lib/availability";
import { formatDuration, formatMoney, LAST_TICKET_KEY, sanitizeSafeUrl, useDemo } from "@/lib/demoStore";
import { formatDateFr, formatEndTime, formatTimeFr, getDakarTodayIso, getUpcomingDakarDays } from "@/lib/locale";
import { enableNotifications } from "@/lib/push";
import { trpcClient } from "@/lib/trpcClient";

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

const TICKETS_CACHE_KEY = "nalia-tickets-cache-v1";

function readLastStoredTicket(reference?: string): StoredTicket | null {
  try {
    if (reference) {
      const cacheRaw = localStorage.getItem(TICKETS_CACHE_KEY);
      if (cacheRaw) {
        const cache = JSON.parse(cacheRaw) as Record<string, StoredTicket>;
        const match = cache[reference.toUpperCase()];
        if (match) return match;
      }
    }
    const raw = localStorage.getItem(LAST_TICKET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTicket;
    if (reference && parsed.reference.toUpperCase() !== reference.toUpperCase()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveTicketOffline(ticket: StoredTicket) {
  try {
    localStorage.setItem(LAST_TICKET_KEY, JSON.stringify(ticket));
    const cacheRaw = localStorage.getItem(TICKETS_CACHE_KEY);
    const cache = cacheRaw ? (JSON.parse(cacheRaw) as Record<string, StoredTicket>) : {};
    cache[ticket.reference.toUpperCase()] = ticket;
    localStorage.setItem(TICKETS_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage quota errors
  }
}

export default function TicketPage() {
  const [, params] = useRoute("/ticket/:id");
  const [, navigate] = useLocation();
  const routeRef = params?.id ? decodeURIComponent(params.id) : "";
  const token = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("token") ?? "";
  const { data, isReady, storageError, setData, addNotification } = useDemo();
  const { isAuthenticated, setupClientPinFromTicket } = useAuthSession();
  const isOnline = useNetworkStatus();

  const [stored, setStored] = useState<StoredTicket | null>(() => readLastStoredTicket(routeRef || undefined));
  const [qr, setQr] = useState(stored?.qrDataUrl ?? "");
  const [qrError, setQrError] = useState(false);
  const [qrRetryKey, setQrRetryKey] = useState(0);
  const [notice, setNotice] = useState("");
  const [reminderEnabled, setReminderEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem("nalia-reminder-enabled") === "1";
    } catch {
      return false;
    }
  });
  const [moveOpen, setMoveOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const days = useMemo(() => getUpcomingDakarDays(7), []);
  const [newDate, setNewDate] = useState(days[0].date);
  const [newTime, setNewTime] = useState("");
  const [moveError, setMoveError] = useState("");
  const [pinStatus, setPinStatus] = useState<{ checked: boolean; hasAccount: boolean; maskedPhone: string }>({
    checked: false,
    hasAccount: false,
    maskedPhone: "",
  });
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const [pinValue, setPinValue] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState("");
  const [pinSaved, setPinSaved] = useState(false);

  useEffect(() => {
    setStored(readLastStoredTicket(routeRef || undefined));
  }, [routeRef]);

  const bookingFromStore = useMemo(() => {
    const targetRef = routeRef || stored?.reference;
    if (!targetRef) return null;
    return data.bookings.find(b => b.id.toUpperCase() === targetRef.toUpperCase()) ?? null;
  }, [data.bookings, routeRef, stored?.reference]);

  useEffect(() => {
    if (bookingFromStore || !routeRef || !token || token.length < 20) return;
    let active = true;
    trpcClient.booking.byTicket
      .query({ reference: routeRef, token })
      .then(remote => {
        if (!active || !remote) return;
        const startsAtIso =
          remote.startsAt instanceof Date
            ? remote.startsAt.toISOString()
            : String(remote.startsAt);
        const endsAtIso =
          remote.endsAt instanceof Date
            ? remote.endsAt.toISOString()
            : String(remote.endsAt);
        setStored({
          reference: remote.reference,
          token,
          salonCode: remote.salonCode,
          salonName: remote.salonName,
          salonAddress: remote.salonAddress,
          serviceName: remote.serviceName,
          duration: remote.duration,
          price: remote.price,
          stylist: remote.stylist,
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          clientName: remote.clientName,
          clientPhone: remote.clientPhone,
          status: remote.status,
          savedAt: new Date().toISOString(),
        });
      })
      .catch(() => {
        // Ignore invalid/offline ticket lookups
      });
    return () => {
      active = false;
    };
  }, [bookingFromStore, routeRef, token]);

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
      const parsedStart = new Date(stored.startsAt);
      const valid = !Number.isNaN(parsedStart.getTime());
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
        dateLabel: valid ? formatDateFr(stored.startsAt, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/").reverse().join("-") : getDakarTodayIso(),
        timeLabel: valid ? formatTimeFr(stored.startsAt) : "09:00",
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
    setQrError(false);
    const url = `${window.location.origin}/ticket/${encodeURIComponent(display.reference)}${display.token ? `?token=${encodeURIComponent(display.token)}` : ""}`;
    QRCode.toDataURL(url, { width: 280, margin: 2, color: { dark: "#000000", light: "#FFFFFF" } })
      .then(dataUrl => {
        setQr(dataUrl);
        const startsAtIso = `${display.dateLabel}T${display.timeLabel}:00.000Z`;
        const endsAtIso = new Date(new Date(startsAtIso).getTime() + display.duration * 60_000).toISOString();
        saveTicketOffline({
          reference: display.reference,
          token: display.token,
          salonCode: display.salonCode,
          salonName: display.salonName,
          salonAddress: display.salonAddress,
          serviceName: display.serviceName,
          duration: display.duration,
          price: display.price,
          stylist: display.stylist,
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          clientName: display.clientName,
          clientPhone: display.clientPhone,
          status: display.status,
          qrDataUrl: dataUrl,
          savedAt: new Date().toISOString(),
        });
      })
      .catch(() => {
        if (stored?.qrDataUrl) {
          setQr(stored.qrDataUrl);
        } else {
          setQrError(true);
        }
      });
  }, [display, qrRetryKey, stored?.qrDataUrl]);

  const activeTicketToken = token || stored?.token || "";
  useEffect(() => {
    if (!isOnline || !display || !activeTicketToken || activeTicketToken.length < 20 || isAuthenticated) {
      return;
    }
    let active = true;
    trpcClient.auth.ticketPinStatus
      .query({ reference: display.reference, token: activeTicketToken })
      .then(res => {
        if (!active) return;
        setPinStatus({ checked: true, hasAccount: res.hasAccount, maskedPhone: res.maskedPhone });
      })
      .catch(() => {
        if (active) setPinStatus({ checked: false, hasAccount: false, maskedPhone: "" });
      });
    return () => {
      active = false;
    };
  }, [activeTicketToken, display, isAuthenticated, isOnline]);

  const handleSaveClientPin = async (event: React.FormEvent) => {
    event.preventDefault();
    setPinError("");
    const cleanPin = pinValue.replace(/\D/g, "");
    const cleanConfirm = pinConfirm.replace(/\D/g, "");
    if (cleanPin.length !== 4) {
      setPinError("Choisissez exactement 4 chiffres.");
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setPinError("Les deux codes PIN ne correspondent pas.");
      return;
    }
    if (!display || !activeTicketToken) return;
    setPinBusy(true);
    try {
      await setupClientPinFromTicket(display.reference, activeTicketToken, cleanPin);
      setPinSaved(true);
      setPinFormOpen(false);
      setPinValue("");
      setPinConfirm("");
      setNotice("Numéro protégé par code PIN. Retrouvez vos rendez-vous dans Profil.");
      window.setTimeout(() => setNotice(""), 3600);
    } catch (err) {
      setPinError(err instanceof Error ? err.message : "Impossible d’activer le code PIN.");
    } finally {
      setPinBusy(false);
    }
  };

  if (!isReady) {
    return (
      <div className="page-frame">
        <Header />
        <main className="ticket-page nalia-mobile-main">
          <ScreenStatePanel
            kind="loading"
            title="Chargement de votre ticket"
            message="Nous récupérons votre dernier ticket enregistré."
          />
        </main>
        <Footer />
      </div>
    );
  }

  if (storageError && !display) {
    return (
      <div className="page-frame">
        <Header />
        <main className="ticket-page nalia-mobile-main">
          <ScreenStatePanel
            kind="error"
            title="Impossible de lire votre ticket"
            message={storageError}
            actionLabel="Recharger la page"
            onAction={() => window.location.reload()}
          />
        </main>
        <Footer />
      </div>
    );
  }

  if (!display) {
    return (
      <div className="page-frame">
        <Header />
        <main className="ticket-missing nalia-mobile-main">
          <OfflineBanner />
          <ScreenStatePanel
            kind={isOnline ? "empty" : "offline"}
            title={isOnline ? "Aucun ticket pour le moment" : "Aucun ticket enregistré hors ligne"}
            message={
              isOnline
                ? "Réservez un créneau dans un salon pour recevoir immédiatement votre ticket QR, même sans compte."
                : "Reconnectez-vous pour trouver un salon et réserver votre premier créneau."
            }
            actionLabel="Trouver un salon"
            onAction={() => navigate("/salon")}
          />
        </main>
        <Footer />
      </div>
    );
  }

  const share = async () => {
    const payload = {
      title: `Ticket chez ${display.salonName}`,
      text: `Mon ticket ${display.reference} · ${formatDateFr(display.dateLabel)} à ${display.timeLabel}`,
      url: window.location.href,
    };
    if (navigator.share) {
      try {
        await navigator.share(payload);
      } catch {
        // cancelled by user
      }
    } else {
      try {
        await navigator.clipboard?.writeText(window.location.href);
        setNotice("Lien du ticket copié");
      } catch {
        setNotice("Copiez le lien depuis la barre d’adresse.");
      }
      window.setTimeout(() => setNotice(""), 2400);
    }
  };

  const reminderMinutes =
    bookingFromStore?.reminderMinutesBefore ??
    data.reminderSettings.minutesBefore ??
    Math.max(15, Math.round((data.reminderSettings.hoursBefore || 0.5) * 60));
  const reminderDelayLabel =
    reminderMinutes < 60 ? `${reminderMinutes} min avant` : `${Math.round(reminderMinutes / 60)} h avant`;

  const enableReminder = async () => {
    const activeToken = token || stored?.token || undefined;
    const result = await enableNotifications({
      salonCode: display.salonCode,
      reference: display.reference,
      ticketToken: activeToken,
      clientPhone: display.clientPhone,
    });
    const active = result.reason !== "denied";
    setReminderEnabled(active);
    try {
      localStorage.setItem("nalia-reminder-enabled", active ? "1" : "0");
    } catch {
      // ignore
    }
    if (bookingFromStore) {
      setData(prev => ({
        ...prev,
        bookings: prev.bookings.map(b =>
          b.id === bookingFromStore.id
            ? {
                ...b,
                reminderEnabled: active,
                whatsappOptIn: active,
                reminderMinutesBefore: reminderMinutes,
                reminderStatus: active ? "scheduled" : "cancelled",
              }
            : b,
        ),
      }));
    }
    if (active && display.clientPhone.replace(/\D/g, "").length >= 8) {
      const startsAtIso = `${display.dateLabel}T${display.timeLabel}:00.000Z`;
      void trpcClient.notifications.scheduleReminder
        .mutate({
          reference: display.reference,
          ticketToken: activeToken,
          salonCode: display.salonCode,
          salonName: display.salonName,
          serviceName: display.serviceName,
          clientName: display.clientName,
          clientPhone: display.clientPhone,
          startsAt: startsAtIso,
          minutesBefore: reminderMinutes,
          channel: data.reminderSettings.channel,
          whatsappOptIn: true,
        })
        .catch(() => {
          // Offline fallback
        });
    } else if (!active) {
      void trpcClient.notifications.cancelReminder
        .mutate({ reference: display.reference, ticketToken: activeToken })
        .catch(() => undefined);
    }
    setNotice(
      result.reason === "denied"
        ? "Alertes navigateur bloquées — les bannières NALIA et le rappel WhatsApp salon restent disponibles."
        : `Rappel activé (${reminderDelayLabel}) sur cet appareil.`,
    );
    window.setTimeout(() => setNotice(""), 3400);
  };

  const salonManagersForMove = data.managers.filter(
    m => m.salonCode.toUpperCase() === display.salonCode.toUpperCase(),
  );
  const selectedMoveDay = days.find(d => d.date === newDate) ?? days[0];
  const moveBookingsForDate = data.bookings.filter(
    b => b.salonCode.toUpperCase() === display.salonCode.toUpperCase() && b.date === newDate && b.status !== "cancelled",
  );
  const moveCandidateSlots = getCandidateSlotsForDay(
    salonManagersForMove,
    display.stylist || "any",
    selectedMoveDay.dayOfWeek,
  );
  const isMoveSlotBlocked = (slot: string) =>
    isSlotBlocked({
      slot,
      duration: display.duration,
      date: newDate,
      selectedStylist: display.stylist || "any",
      salonCode: display.salonCode,
      salonManagers: salonManagersForMove,
      bookingsForDate: moveBookingsForDate,
      blockedRanges: data.blockedRanges,
      excludeBookingId: display.reference,
    });

  const confirmMove = () => {
    setMoveError("");
    if (!newTime) {
      setMoveError("Choisissez un nouveau créneau libre.");
      return;
    }
    if (isMoveSlotBlocked(newTime)) {
      setNewTime("");
      setMoveError("Ce créneau vient d’être pris. Choisissez-en un autre.");
      return;
    }
    setData(prev => ({
      ...prev,
      bookings: prev.bookings.map(b =>
        b.id.toUpperCase() === display.reference.toUpperCase()
          ? { ...b, date: newDate, time: newTime, status: "confirmed" }
          : b,
      ),
    }));
    const startsAtIso = `${newDate}T${newTime}:00.000Z`;
    const endsAtIso = new Date(new Date(startsAtIso).getTime() + display.duration * 60_000).toISOString();
    try {
      localStorage.setItem(
        LAST_TICKET_KEY,
        JSON.stringify({
          ...(stored ?? {}),
          reference: display.reference,
          token: display.token,
          salonCode: display.salonCode,
          salonName: display.salonName,
          salonAddress: display.salonAddress,
          serviceName: display.serviceName,
          duration: display.duration,
          price: display.price,
          stylist: display.stylist,
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          clientName: display.clientName,
          clientPhone: display.clientPhone,
          status: "confirmed",
          savedAt: new Date().toISOString(),
        }),
      );
      setStored(readLastStoredTicket(routeRef || undefined));
    } catch {
      // ignore
    }
    addNotification({
      title: "Ticket déplacé",
      body: `${display.clientName} a déplacé son RDV (${display.reference}) au ${formatDateFr(newDate)} à ${newTime}.`,
      audience: "salon",
      salonCode: display.salonCode,
      kind: "booking_reminder",
      targetUrl: "/gestion",
    });
    setMoveOpen(false);
    setNewTime("");
    setNotice(`RDV déplacé au ${formatDateFr(newDate)} à ${newTime}.`);
    window.setTimeout(() => setNotice(""), 3000);
  };

  const confirmCancel = () => {
    setData(prev => ({
      ...prev,
      bookings: prev.bookings.map(b =>
        b.id.toUpperCase() === display.reference.toUpperCase() ? { ...b, status: "cancelled" } : b,
      ),
    }));
    try {
      localStorage.setItem(
        LAST_TICKET_KEY,
        JSON.stringify({
          ...(stored ?? {}),
          reference: display.reference,
          salonCode: display.salonCode,
          salonName: display.salonName,
          serviceName: display.serviceName,
          startsAt: `${display.dateLabel}T${display.timeLabel}:00.000Z`,
          endsAt: `${display.dateLabel}T${display.timeLabel}:00.000Z`,
          status: "cancelled",
          savedAt: new Date().toISOString(),
        }),
      );
      setStored(readLastStoredTicket(routeRef || undefined));
    } catch {
      // ignore
    }
    addNotification({
      title: "Ticket annulé",
      body: `${display.clientName} a annulé le RDV ${display.reference} du ${formatDateFr(display.dateLabel)} à ${display.timeLabel}.`,
      audience: "salon",
      salonCode: display.salonCode,
      kind: "system",
      targetUrl: "/gestion",
    });
    setCancelOpen(false);
    setNotice("Votre rendez-vous a été annulé. Le créneau est de nouveau libre.");
    window.setTimeout(() => setNotice(""), 3500);
  };

  const downloadCalendar = () => {
    const dtStartRaw = `${display.dateLabel.replace(/-/g, "")}T${display.timeLabel.replace(":", "")}00`;
    const startObj = new Date(`${display.dateLabel}T${display.timeLabel}:00Z`);
    const endObj = Number.isNaN(startObj.getTime())
      ? null
      : new Date(startObj.getTime() + display.duration * 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const dtEndRaw = endObj
      ? `${endObj.getUTCFullYear()}${pad(endObj.getUTCMonth() + 1)}${pad(endObj.getUTCDate())}T${pad(endObj.getUTCHours())}${pad(endObj.getUTCMinutes())}00`
      : dtStartRaw;
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//NALIA//Ticket//FR",
      "BEGIN:VEVENT",
      `UID:${display.reference}@nalia.app`,
      `DTSTART:${dtStartRaw}Z`,
      `DTEND:${dtEndRaw}Z`,
      `SUMMARY:${display.serviceName} — ${display.salonName}`,
      `LOCATION:${display.salonAddress || display.salonName}`,
      `DESCRIPTION:Ticket ${display.reference} · Gérante : ${display.stylist} · ${formatMoney(display.price)}`,
      "BEGIN:VALARM",
      `TRIGGER:-PT${reminderMinutes}M`,
      "ACTION:DISPLAY",
      `DESCRIPTION:Rappel (${reminderDelayLabel}) — ${display.salonName}`,
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `nalia-ticket-${display.reference}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice(`Rappel ajouté au calendrier (${reminderDelayLabel}).`);
    window.setTimeout(() => setNotice(""), 2600);
  };

  const salonForContact = data.salons.find(s => s.code === display.salonCode);
  const salonWhatsappUrl = (() => {
    const raw = (salonForContact?.phone || "").replace(/\D/g, "");
    if (raw.length < 8) return "";
    const normalized = raw.length === 9 ? `221${raw}` : raw;
    const msg = encodeURIComponent(
      `Bonjour ${display.salonName}, je viens de réserver le créneau du ${formatDateFr(display.dateLabel)} à ${display.timeLabel} pour « ${display.serviceName} » (réf. ${display.reference}). Mon nom est ${display.clientName}. Merci de me confirmer.`,
    );
    return `https://wa.me/${normalized}?text=${msg}`;
  })();

  const statusLabel =
    display.status === "confirmed"
      ? "Confirmé"
      : display.status === "checked_in"
        ? "Présente"
        : "Annulé";

  return (
    <div className="page-frame nalia-has-sticky-cta">
      <Header />
      <main className="ticket-page nalia-mobile-main">
        <OfflineBanner message="Vous êtes hors ligne. Ce ticket reste valide et prêt à être scanné au salon." />
        <Link href={`/salon/${display.salonCode}`} className="back-link nalia-touch-link">
          <ArrowLeft size={16} aria-hidden="true" /> Retour au salon
        </Link>

        <div className="ticket-confirmation">
          <span className="confirmed-icon" aria-hidden="true">
            <Check size={20} />
          </span>
          <div>
            <span className="eyebrow">Ticket confirmé</span>
            <h1>Votre créneau est réservé.</h1>
            <p>Montrez ce ticket à la gérante dès votre arrivée au salon.</p>
            {(display.offlineOnly || !isOnline) && (
              <p className="ticket-offline-note">
                <WifiOff size={15} aria-hidden="true" /> Ticket enregistré sur votre téléphone (accessible hors ligne).
              </p>
            )}
          </div>
        </div>

        <div className="full-ticket">
          <div className="full-ticket-main">
            <div className="ticket-brand-row">
              <span className="small-brand">
                <img src="/brand/nalia-app-icon.png" alt="" className="small-brand-icon" /> NALIA
              </span>
              <span className="nalia-status-text">{statusLabel}</span>
            </div>
            <div className="ticket-shop">
              <div className="ticket-shop-head">
                {sanitizeSafeUrl(salonForContact?.logoUrl) && (
                  <img
                    src={sanitizeSafeUrl(salonForContact?.logoUrl)}
                    alt={`Logo ${display.salonName}`}
                    className="ticket-salon-logo"
                  />
                )}
                <div>
                  <span className="eyebrow">Votre salon</span>
                  <h2>{display.salonName}</h2>
                  <p>
                    <MapPin size={15} aria-hidden="true" /> {display.salonAddress}
                  </p>
                </div>
              </div>
            </div>
            <div className="full-ticket-separator" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <div className="ticket-data-grid">
              <div>
                <small>Prestation</small>
                <b>{display.serviceName}</b>
                <span className="nalia-tabular">{formatDuration(display.duration)}</span>
              </div>
              <div>
                <small>Créneau (Africa/Dakar)</small>
                <b>{formatDateFr(display.dateLabel)}</b>
                <span className="nalia-tabular">
                  <CalendarDays size={14} aria-hidden="true" /> {display.timeLabel}
                  {formatEndTime(display.timeLabel, display.duration)
                    ? ` → ${formatEndTime(display.timeLabel, display.duration)}`
                    : ""}
                </span>
              </div>
              <div>
                <small>Gérante</small>
                <b>{display.stylist}</b>
                <span>
                  <User size={14} aria-hidden="true" /> {display.clientName}
                </span>
              </div>
              <div>
                <small>À régler au salon</small>
                <b className="nalia-tabular">{formatMoney(display.price)}</b>
                <span>Aucun paiement en ligne</span>
              </div>
            </div>
            <div className="ticket-id-row">
              <span>Référence du ticket</span>
              <strong className="nalia-tabular">{display.reference}</strong>
            </div>
          </div>

          <div className="full-ticket-qr">
            <div className="qr-heading">
              <QrCode size={16} aria-hidden="true" /> QR du ticket
            </div>
            {qrError ? (
              <div className="nalia-qr-error">
                <p>Impossible d’afficher le QR. Montrez simplement la référence {display.reference}.</p>
                <button
                  type="button"
                  className="button button-secondary nalia-touch-btn"
                  onClick={() => setQrRetryKey(k => k + 1)}
                >
                  Réessayer
                </button>
              </div>
            ) : qr ? (
              <img src={qr} alt={`QR code du ticket ${display.reference}`} />
            ) : (
              <div className="qr-loading">Préparation du QR…</div>
            )}
            <p>À présenter à votre arrivée.</p>
            <span className="qr-id nalia-tabular">{display.reference}</span>
          </div>
        </div>

        <div className="nalia-reminder-status" role="status">
          <Bell size={16} aria-hidden="true" />
          <span>
            Rappel automatique :{" "}
            <b>
              {(bookingFromStore?.reminderEnabled ?? bookingFromStore?.whatsappOptIn ?? reminderEnabled)
                ? `Activé (${reminderDelayLabel} · notification & WhatsApp)`
                : "Inactif"}
            </b>
          </span>
        </div>

        {isOnline && activeTicketToken.length >= 20 && (
          <section className="ticket-pin-card" aria-label="Protection du numéro par code PIN">
            {pinSaved || isAuthenticated ? (
              <div className="ticket-pin-done">
                <span className="ticket-pin-icon" aria-hidden="true"><ShieldCheck size={18} /></span>
                <div>
                  <b>Numéro protégé</b>
                  <p>Votre numéro est maintenant votre compte client. Retrouvez tous vos rendez-vous depuis votre profil.</p>
                </div>
                <Link href="/profil" className="button button-secondary button-small">
                  Mon profil
                </Link>
              </div>
            ) : pinStatus.hasAccount ? (
              <div className="ticket-pin-done">
                <span className="ticket-pin-icon" aria-hidden="true"><Lock size={18} /></span>
                <div>
                  <b>Numéro déjà protégé{pinStatus.maskedPhone ? ` (${pinStatus.maskedPhone})` : ""}</b>
                  <p>Connectez-vous avec votre téléphone et votre code PIN pour retrouver tous vos rendez-vous.</p>
                </div>
                <Link href="/connexion?next=%2Fprofil" className="button button-secondary button-small">
                  Connexion
                </Link>
              </div>
            ) : pinStatus.checked && !pinFormOpen ? (
              <div className="ticket-pin-invite">
                <span className="ticket-pin-icon" aria-hidden="true"><Lock size={18} /></span>
                <div>
                  <b>Protéger ce numéro avec un code PIN (facultatif)</b>
                  <p>Créez un code à 4 chiffres pour retrouver vos rendez-vous sur n’importe quel téléphone, sans email ni mot de passe.</p>
                </div>
                <button
                  type="button"
                  className="button button-primary button-small"
                  onClick={() => setPinFormOpen(true)}
                >
                  Créer mon PIN
                </button>
              </div>
            ) : pinFormOpen ? (
              <form className="ticket-pin-form" onSubmit={handleSaveClientPin}>
                <div className="ticket-pin-head">
                  <div>
                    <span className="eyebrow">Facultatif · 4 chiffres</span>
                    <b>Protéger {pinStatus.maskedPhone || "mon numéro"}</b>
                  </div>
                  <button
                    type="button"
                    className="button button-quiet button-small"
                    onClick={() => {
                      setPinFormOpen(false);
                      setPinError("");
                    }}
                  >
                    Fermer
                  </button>
                </div>
                <div className="ticket-pin-fields">
                  <label>
                    Code PIN (4 chiffres)
                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="\d{4}"
                      maxLength={4}
                      placeholder="••••"
                      required
                      value={pinValue}
                      onChange={e => setPinValue(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    />
                  </label>
                  <label>
                    Confirmer le PIN
                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="\d{4}"
                      maxLength={4}
                      placeholder="••••"
                      required
                      value={pinConfirm}
                      onChange={e => setPinConfirm(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    />
                  </label>
                </div>
                {pinError && <p className="nalia-error-box" role="alert">{pinError}</p>}
                <button type="submit" className="button button-primary button-wide" disabled={pinBusy}>
                  {pinBusy ? "Activation…" : "Protéger mon numéro"}
                </button>
              </form>
            ) : null}
          </section>
        )}

        <div className="ticket-actions">
          <button
            type="button"
            className="button button-primary nalia-touch-btn nalia-desktop-confirm"
            onClick={() => window.print()}
          >
            <Download size={17} aria-hidden="true" /> Enregistrer le ticket
          </button>
          {display.status === "confirmed" && (
            <>
              <button
                type="button"
                className="button button-secondary nalia-touch-btn"
                onClick={() => {
                  setNewDate(display.dateLabel >= days[0].date ? display.dateLabel : days[0].date);
                  setNewTime("");
                  setMoveError("");
                  setMoveOpen(true);
                }}
              >
                <CalendarDays size={17} aria-hidden="true" /> Déplacer
              </button>
              <button
                type="button"
                className="button button-secondary nalia-touch-btn nalia-danger-btn"
                onClick={() => setCancelOpen(true)}
              >
                <X size={17} aria-hidden="true" /> Annuler
              </button>
            </>
          )}
          <button type="button" className="button button-secondary nalia-touch-btn" onClick={downloadCalendar}>
            <CalendarPlus size={17} aria-hidden="true" /> Calendrier
          </button>
          <button type="button" className="button button-secondary nalia-touch-btn" onClick={share}>
            <Share2 size={17} aria-hidden="true" /> Partager
          </button>
          <button type="button" className="button button-secondary nalia-touch-btn" onClick={enableReminder}>
            <Bell size={17} aria-hidden="true" /> {(bookingFromStore?.reminderEnabled ?? reminderEnabled) ? "Rappel actif" : "Activer le rappel"}
          </button>
          {salonWhatsappUrl && (
            <a
              href={salonWhatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="button button-whatsapp nalia-touch-btn"
            >
              <MessageCircle size={17} aria-hidden="true" /> Contacter le salon (WhatsApp)
            </a>
          )}
        </div>

        <div className="ticket-pwa-hint">
          <Smartphone size={16} aria-hidden="true" />
          <span>
            Retrouvez ce ticket à tout moment depuis <b>Mon ticket</b>, même sans connexion.
          </span>
        </div>
        {notice && (
          <div className="copy-notice" role="status">
            <TicketCheck size={16} aria-hidden="true" /> {notice}
          </div>
        )}
      </main>

      <div className="nalia-sticky-cta-bar" role="region" aria-label="Action principale du ticket">
        <div className="nalia-sticky-cta-summary">
          <b className="nalia-tabular">{display.reference}</b>
          <span className="nalia-tabular">{display.timeLabel} · {formatMoney(display.price)}</span>
        </div>
        <button
          type="button"
          className="button button-primary nalia-sticky-cta-btn"
          onClick={() => window.print()}
        >
          <Download size={18} aria-hidden="true" />
          <span>Enregistrer le ticket</span>
        </button>
      </div>

      <Footer hideMobileNav />

      {moveOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => setMoveOpen(false)}>
          <section className="scan-modal" role="dialog" aria-modal="true" aria-labelledby="move-ticket-title" onClick={e => e.stopPropagation()}>
            <div className="scan-modal-head">
              <span className="eyebrow">Déplacer mon ticket</span>
              <button type="button" onClick={() => setMoveOpen(false)} aria-label="Fermer"><X size={19} /></button>
            </div>
            <h3 id="move-ticket-title">Choisissez un nouveau créneau</h3>
            <div className="date-strip" style={{ marginTop: 12 }}>
              {days.slice(0, 5).map(day => (
                <button
                  type="button"
                  key={day.date}
                  className={newDate === day.date ? "date-active" : ""}
                  onClick={() => { setNewDate(day.date); setNewTime(""); setMoveError(""); }}
                >
                  <small>{day.isToday ? "Auj." : day.isTomorrow ? "Dem." : day.weekday}</small>
                  <b className="nalia-tabular">{day.number}</b>
                  <small>{day.month}</small>
                </button>
              ))}
            </div>
            {moveCandidateSlots.length === 0 ? (
              <p className="select-prompt" style={{ marginTop: 12 }}>Aucun créneau ouvert ce jour. Choisissez une autre date.</p>
            ) : (
              <div className="time-grid" style={{ marginTop: 12 }}>
                {moveCandidateSlots.map(slot => {
                  const blocked = isMoveSlotBlocked(slot);
                  return (
                    <button
                      type="button"
                      key={slot}
                      disabled={blocked}
                      className={`nalia-tabular ${newTime === slot ? "time-active" : ""}`}
                      onClick={() => { setNewTime(slot); setMoveError(""); }}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
            )}
            {moveError && <p className="nalia-error-box" role="alert" style={{ marginTop: 12 }}>{moveError}</p>}
            <button type="button" className="button button-primary button-wide nalia-touch-btn" style={{ marginTop: 14 }} onClick={confirmMove}>
              Confirmer le nouveau créneau
            </button>
          </section>
        </div>
      )}

      {cancelOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => setCancelOpen(false)}>
          <section className="scan-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-ticket-title" onClick={e => e.stopPropagation()}>
            <div className="scan-modal-head">
              <span className="eyebrow">Annuler ce ticket</span>
              <button type="button" onClick={() => setCancelOpen(false)} aria-label="Fermer"><X size={19} /></button>
            </div>
            <h3 id="cancel-ticket-title">Annuler votre rendez-vous ?</h3>
            <p className="small-muted">
              Le créneau du {formatDateFr(display.dateLabel)} à {display.timeLabel} chez {display.salonName} sera immédiatement libéré.
            </p>
            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <button type="button" className="button button-secondary nalia-touch-btn" style={{ flex: 1 }} onClick={() => setCancelOpen(false)}>
                Garder mon ticket
              </button>
              <button type="button" className="button nalia-danger-solid-btn nalia-touch-btn" style={{ flex: 1 }} onClick={confirmCancel}>
                Confirmer l’annulation
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
