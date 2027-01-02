import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  Heart,
  Lock,
  MapPin,
  Phone,
  QrCode,
  Scissors,
  Search,
  Sparkles,
  User,
} from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { OfflineBanner, ScreenStatePanel, useNetworkStatus } from "@/components/ScreenState";
import { useAuthSession } from "@/contexts/AuthContext";
import QrScannerModal, { extractSalonCodeFromQr } from "@/components/QrScannerModal";
import { readClientProfile, toggleFavoriteSalon } from "@/lib/clientProfile";
import {
  formatDuration,
  formatMoney,
  isSalonPlan,
  LAST_TICKET_KEY,
  makeId,
  normalizeServiceCategory,
  recordRecentSalon,
  sanitizeSafeUrl,
  useDemo,
} from "@/lib/demoStore";
import {
  findFirstFreeManager,
  getCandidateSlotsForDay,
  getNextAvailableSlot,
  isSlotBlocked as isSlotBlockedByRules,
} from "@/lib/availability";
import {
  formatDateFr,
  formatEndTime,
  getUpcomingDakarDays,
} from "@/lib/locale";
import { trpcClient } from "@/lib/trpcClient";

const GUEST_FAVS_KEY = "nalia-guest-favorites";
const GUEST_CONTACT_KEY = "nalia-guest-contact";

function readGuestFavorites(): string[] {
  try {
    const raw = localStorage.getItem(GUEST_FAVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function saveGuestContact(name: string, phone: string) {
  try {
    localStorage.setItem(GUEST_CONTACT_KEY, JSON.stringify({ name, phone }));
  } catch {
    // ignore storage errors
  }
}

function readGuestContact(): { name: string; phone: string } {
  try {
    const raw = localStorage.getItem(GUEST_CONTACT_KEY);
    if (!raw) return { name: "", phone: "" };
    const parsed = JSON.parse(raw) as { name?: string; phone?: string };
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
    };
  } catch {
    return { name: "", phone: "" };
  }
}

export function SalonSearch() {
  const { data, isReady, storageError } = useDemo();
  const isOnline = useNetworkStatus();
  const [query, setQuery] = useState("");
  const [, navigate] = useLocation();
  const [scannerOpen, setScannerOpen] = useState(false);

  const approvedSalons = useMemo(
    () => data.salons.filter(salon => salon.status === "approved"),
    [data.salons],
  );

  const filteredSalons = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("fr");
    if (!q) return approvedSalons;
    return approvedSalons.filter(salon => {
      const salonManagers = data.managers.filter(m => m.salonCode === salon.code);
      const matchesSalon =
        salon.name.toLocaleLowerCase("fr").includes(q) ||
        salon.code.toLocaleLowerCase("fr").includes(q) ||
        salon.city.toLocaleLowerCase("fr").includes(q) ||
        salon.address.toLocaleLowerCase("fr").includes(q);
      const matchesManager = salonManagers.some(m => m.name.toLocaleLowerCase("fr").includes(q));
      const matchesService = salon.services.some(s => s.name.toLocaleLowerCase("fr").includes(q));
      return matchesSalon || matchesManager || matchesService;
    });
  }, [approvedSalons, data.managers, query]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = query.trim().toUpperCase();
    const exact = approvedSalons.find(salon => salon.code.toUpperCase() === cleaned);
    if (exact) {
      navigate(`/salon/${encodeURIComponent(exact.code)}`);
    } else if (filteredSalons.length === 1) {
      navigate(`/salon/${encodeURIComponent(filteredSalons[0].code)}`);
    }
  };

  const handleQrDetected = (raw: string) => {
    const code = extractSalonCodeFromQr(raw);
    setScannerOpen(false);
    if (code) navigate(`/salon/${encodeURIComponent(code)}`);
  };

  return (
    <div className="page-frame">
      <Header active="find" />
      <main className="search-page nalia-mobile-main">
        <OfflineBanner />
        <Link href="/" className="back-link nalia-touch-link">
          <ArrowLeft size={16} aria-hidden="true" /> Accueil
        </Link>

        <section className="search-hero-box">
          <span className="eyebrow">Trouver un salon</span>
          <h1>Réservez sans créer de compte.</h1>
          <p>
            Entrez le nom, la ville, la gérante ou le code du salon pour choisir votre prestation et votre créneau.
          </p>

          <form onSubmit={handleSubmit} className="smart-search-form">
            <div className="smart-search-input">
              <Search size={19} aria-hidden="true" />
              <input
                aria-label="Rechercher un salon"
                placeholder="Nom, ville, gérante ou code"
                value={query}
                onChange={e => setQuery(e.target.value)}
                autoComplete="off"
              />
              <button type="submit" className="button button-primary nalia-touch-btn">
                Chercher
              </button>
            </div>
            <button
              type="button"
              className="button button-secondary scan-salon-btn nalia-touch-btn"
              onClick={() => setScannerOpen(true)}
            >
              <QrCode size={18} aria-hidden="true" /> Scanner le QR du salon
            </button>
          </form>
        </section>

        <section className="salon-directory" aria-label="Salons disponibles">
          <div className="directory-head">
            <h2>{query.trim() ? `Résultats (${filteredSalons.length})` : "Salons disponibles"}</h2>
            <span className="small-muted">Touchez un salon pour voir ses prestations</span>
          </div>

          {!isReady ? (
            <ScreenStatePanel
              kind="loading"
              title="Chargement des salons"
              message="Nous récupérons les salons disponibles."
            />
          ) : storageError ? (
            <ScreenStatePanel
              kind="error"
              title="Lecture impossible"
              message={storageError}
              actionLabel="Recharger la page"
              onAction={() => window.location.reload()}
            />
          ) : !isOnline && approvedSalons.length === 0 ? (
            <ScreenStatePanel
              kind="offline"
              title="Connexion absente"
              message="Aucun salon n’est enregistré sur ce téléphone. Reconnectez-vous pour trouver un salon et réserver un créneau."
              actionLabel="Réessayer"
              onAction={() => window.location.reload()}
            />
          ) : filteredSalons.length === 0 ? (
            approvedSalons.length === 0 ? (
              <ScreenStatePanel
                kind="empty"
                title="Aucun salon disponible pour le moment"
                message="Vous tenez un salon ? Inscrivez-le pour afficher vos prestations et recevoir vos tickets."
                actionLabel="Inscrire mon salon"
                onAction={() => navigate("/inscrire")}
              />
            ) : (
              <ScreenStatePanel
                kind="empty"
                title={`Aucun résultat pour « ${query} »`}
                message="Vérifiez l’orthographe ou essayez la ville ou le code indiqué au salon."
                actionLabel="Voir tous les salons"
                onAction={() => setQuery("")}
              />
            )
          ) : (
            <div className="directory-grid">
              {filteredSalons.map(salon => {
                const managers = data.managers.filter(m => m.salonCode === salon.code);
                const hasHair = salon.services.some(s => s.category === "coiffure");
                const hasMakeup = salon.services.some(s => s.category === "maquillage");
                const cover = salon.portfolioPhotos[0]?.imageUrl;
                const safeLogo = sanitizeSafeUrl(salon.logoUrl);
                const nextSlot = getNextAvailableSlot({
                  salon,
                  managers: data.managers,
                  bookings: data.bookings,
                  blockedRanges: data.blockedRanges,
                });
                return (
                  <Link
                    key={salon.id}
                    href={`/salon/${encodeURIComponent(salon.code)}`}
                    className="directory-card"
                  >
                    <div className="directory-photo">
                      {cover ? (
                        <img
                          src={cover}
                          alt={salon.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                      ) : safeLogo ? (
                        <img
                          src={safeLogo}
                          alt={`Logo de ${salon.name}`}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <Scissors size={28} aria-hidden="true" />
                      )}
                      {cover && safeLogo && (
                        <img
                          src={safeLogo}
                          alt={`Logo ${salon.name}`}
                          className="directory-logo-badge"
                          loading="lazy"
                        />
                      )}
                      <span className="directory-code">{salon.code}</span>
                    </div>
                    <div className="directory-body">
                      <h3>{salon.name}</h3>
                      <p className="directory-loc">
                        <MapPin size={15} aria-hidden="true" /> {salon.city}{salon.address ? ` · ${salon.address}` : ""}
                      </p>
                      <p className="nalia-meta-line nalia-tabular">
                        <Clock3 size={14} aria-hidden="true" style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
                        {nextSlot ? `Prochain créneau : ${nextSlot.label}` : "Complet sur 7 jours"}
                      </p>
                      <p className="nalia-meta-line" style={{ marginTop: -4 }}>
                        {[
                          hasHair ? "Coiffure" : null,
                          hasMakeup ? "Maquillage" : null,
                          managers.length > 0
                            ? `${managers.length} gérante${managers.length > 1 ? "s" : ""}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || `${salon.services.filter(s => s.active !== false).length} prestation${salon.services.length > 1 ? "s" : ""}`}
                      </p>
                      <span className="directory-cta">
                        Réserver <ArrowRight size={16} aria-hidden="true" />
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </main>
      <Footer />

      {scannerOpen && (
        <QrScannerModal
          onDetected={handleQrDetected}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}

export function SalonPublic() {
  const [, params] = useRoute("/salon/:code");
  const code = decodeURIComponent(params?.code ?? "").toUpperCase();
  const [, navigate] = useLocation();
  const { data, isReady, storageError, setData, addNotification } = useDemo();
  const { user } = useAuthSession();
  const isOnline = useNetworkStatus();

  const salon = useMemo(
    () => data.salons.find(item => item.code.toUpperCase() === code && item.status === "approved"),
    [data.salons, code],
  );
  const salonManagers = useMemo(
    () => data.managers.filter(m => m.salonCode.toUpperCase() === code),
    [data.managers, code],
  );

  const [lookupState, setLookupState] = useState<"idle" | "loading" | "pending" | "unavailable" | "not_found" | "error">("idle");
  const [lookupSalonName, setLookupSalonName] = useState<string | null>(null);

  useEffect(() => {
    if (!code || salon) {
      setLookupState("idle");
      return;
    }
    let active = true;
    setLookupState("loading");
    setLookupSalonName(null);
    trpcClient.publicSalon.byCode
      .query({ code })
      .then(remote => {
        if (!active || !remote) return;
        setData(prev => {
          const upperCode = remote.code.toUpperCase();
          const existing = prev.salons.find(s => s.code.toUpperCase() === upperCode);
          const localManagersById = new Map(prev.managers.map(m => [m.id, m]));
          const remotePhotos = (Array.isArray(remote.portfolioPhotos) ? remote.portfolioPhotos : [])
            .map(p => ({ safeUrl: sanitizeSafeUrl(p.imageUrl), p }))
            .filter((entry): entry is { safeUrl: string; p: (typeof remote.portfolioPhotos)[number] } => Boolean(entry.safeUrl))
            .map(({ safeUrl, p }) => ({
              id: p.id,
              title: p.title,
              category: p.category,
              serviceType: normalizeServiceCategory(p.serviceType),
              linkedServiceId: p.linkedServiceId || undefined,
              imageUrl: safeUrl,
              durationMinutes: p.durationMinutes,
            }));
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
            subscriptionExpiresAt: remote.subscriptionExpiresAt ?? existing?.subscriptionExpiresAt,
            description: remote.description || existing?.description || "",
            plan: isSalonPlan(remote.plan) ? remote.plan : (existing?.plan ?? "free"),
            requestedPlan: isSalonPlan(remote.requestedPlan) ? remote.requestedPlan : existing?.requestedPlan,
            trialEndsAt: remote.trialEndsAt ?? existing?.trialEndsAt,
            trialActive: remote.trialActive ?? existing?.trialActive,
            trialDaysRemaining: remote.trialDaysRemaining ?? existing?.trialDaysRemaining,
            subscriptionExpired: remote.subscriptionExpired,
            canAcceptBookings: remote.canAcceptBookings,
            portfolioCategories: Array.isArray(remote.portfolioCategories) ? remote.portfolioCategories : [],
            portfolioPhotos: remotePhotos,
            logoUrl: sanitizeSafeUrl(remote.logoUrl),
            services: remote.services.map(srv => ({
              id: String(srv.id),
              name: srv.name,
              description: srv.description || "Prestation réalisée sur rendez-vous.",
              duration: srv.duration,
              price: srv.price,
              category: normalizeServiceCategory(srv.category),
              photoUrl: sanitizeSafeUrl(srv.photoUrl),
              active: true,
            })),
          };
          const mergedManagers = [
            ...(Array.isArray(remote.staff) ? remote.staff : []).map(member => {
              const localMatch = localManagersById.get(member.id);
              return {
                id: member.id,
                salonCode: remote.code,
                name: member.name,
                email: localMatch?.email ?? "",
                phone: localMatch?.phone ?? "",
                role: member.role,
                pinHash: localMatch?.pinHash,
                availableDays: member.availableDays,
                availableSlots: member.availableSlots,
              };
            }),
            ...prev.managers.filter(m => m.salonCode.toUpperCase() !== upperCode),
          ];
          const mergedBlockedRanges = [
            ...(Array.isArray(remote.blockedRanges) ? remote.blockedRanges : []).map(range => ({
              id: range.id,
              salonCode: remote.code,
              managerName: range.managerName,
              date: range.date,
              startTime: range.startTime,
              endTime: range.endTime,
              reason: range.reason,
            })),
            ...prev.blockedRanges.filter(b => b.salonCode.toUpperCase() !== upperCode),
          ];
          const others = prev.salons.filter(s => s.code.toUpperCase() !== upperCode);
          return { ...prev, salons: [merged, ...others], managers: mergedManagers, blockedRanges: mergedBlockedRanges };
        });
        setLookupState("idle");
      })
      .catch(async () => {
        if (!active) return;
        try {
          const status = await trpcClient.publicSalon.checkStatus.query({ code });
          if (!active) return;
          if (status.state === "pending") {
            setLookupSalonName(status.name ?? null);
            setLookupState("pending");
          } else if (status.state === "unavailable") {
            setLookupState("unavailable");
          } else if (status.state === "not_found") {
            setLookupState("not_found");
          } else {
            setLookupState("error");
          }
        } catch {
          if (!active) return;
          setLookupState("error");
        }
      });
    return () => {
      active = false;
    };
  }, [code, salon, setData]);

  useEffect(() => {
    if (!salon) return;
    recordRecentSalon({
      code: salon.code,
      name: salon.name,
      city: salon.city,
      logoUrl: salon.logoUrl,
    });
  }, [salon]);

  const days = useMemo(() => getUpcomingDakarDays(7), []);
  const [serviceId, setServiceId] = useState("");
  const [selectedHairstyle, setSelectedHairstyle] = useState<{
    photoId: string;
    title: string;
    durationMinutes: number;
  } | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState<string>("any");
  const [categoryFilter, setCategoryFilter] = useState<"all" | "coiffure" | "maquillage">("all");
  const [date, setDate] = useState(days[0].date);
  const [time, setTime] = useState("");
  const [serverIntervals, setServerIntervals] = useState<
    Array<{ startsAt: string; endsAt: string; staffId?: string; stylist?: string }>
  >([]);

  const savedProfile = useMemo(() => readClientProfile(user?.openId), [user?.openId]);
  const guestContact = useMemo(() => readGuestContact(), []);
  const initialName = savedProfile?.fullName || user?.name || guestContact.name;
  const initialPhone = savedProfile?.phone || user?.phone || guestContact.phone;
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [editingContact, setEditingContact] = useState(
    () => !(initialName.trim().length >= 2 && initialPhone.replace(/\D/g, "").length >= 8),
  );
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [galleryCategory, setGalleryCategory] = useState("Toutes");
  const [whatsappOptIn, setWhatsappOptIn] = useState(true);

  const selectedManager = useMemo(
    () => (selectedStaffId === "any" ? undefined : salonManagers.find(m => m.id === selectedStaffId)),
    [salonManagers, selectedStaffId],
  );
  const selectedStylist = selectedManager?.name ?? "any";

  // Fetch live server-side reserved intervals filtered by selected staff member.
  useEffect(() => {
    if (!isOnline || !salon || !salon.dbId) {
      setServerIntervals([]);
      return;
    }
    let active = true;
    const fromIso = `${date}T00:00:00.000Z`;
    const toIso = `${date}T23:59:59.999Z`;
    trpcClient.publicSalon.reservedIntervals
      .query({
        code: salon.code,
        from: fromIso,
        to: toIso,
        staffId: selectedStaffId === "any" ? undefined : selectedStaffId,
      })
      .then(rows => {
        if (!active) return;
        setServerIntervals(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (active) setServerIntervals([]);
      });
    return () => {
      active = false;
    };
  }, [date, isOnline, salon, selectedStaffId]);

  const [favCodes, setFavCodes] = useState<string[]>(() =>
    user ? savedProfile?.favoriteSalonCodes ?? [] : readGuestFavorites(),
  );
  const isFavorite = favCodes.includes(code);

  const handleToggleFavorite = () => {
    if (user) {
      const updated = toggleFavoriteSalon(user.openId, code);
      setFavCodes(updated);
      return;
    }
    const next = favCodes.includes(code)
      ? favCodes.filter(c => c !== code)
      : [code, ...favCodes];
    setFavCodes(next);
    try {
      localStorage.setItem(GUEST_FAVS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const activeServices = useMemo(
    () => (salon ? salon.services.filter(item => item.active !== false) : []),
    [salon],
  );

  const visibleServices = useMemo(() => {
    if (categoryFilter === "all") return activeServices;
    return activeServices.filter(item => item.category === categoryFilter);
  }, [activeServices, categoryFilter]);

  const service = activeServices.find(s => s.id === serviceId) ?? activeServices[0];
  const effectiveDuration = selectedHairstyle?.durationMinutes ?? service?.duration ?? 60;
  const endTimeLabel = time ? formatEndTime(time, effectiveDuration) : "";
  const selectedDayObj = days.find(d => d.date === date) ?? days[0];

  const salonBookingsForDate = useMemo(() => {
    const local = data.bookings.filter(
      b => b.salonCode === code && b.date === date && b.status !== "cancelled",
    );
    const remoteAsBookings = serverIntervals.map((interval, idx) => {
      const start = new Date(interval.startsAt);
      const end = new Date(interval.endsAt);
      const startHHmm = interval.startsAt.slice(11, 16);
      const duration = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000));
      return {
        id: `srv-${idx}-${interval.startsAt}`,
        ticketToken: "",
        salonCode: code,
        salonName: salon?.name ?? "",
        serviceId: "",
        serviceName: "",
        duration,
        price: 0,
        staffId: interval.staffId,
        stylist: interval.stylist || selectedManager?.name || "Équipe principale",
        date,
        time: startHHmm,
        clientName: "",
        clientPhone: "",
        status: "confirmed" as const,
      };
    });
    return [...local, ...remoteAsBookings];
  }, [code, data.bookings, date, salon?.name, selectedManager?.name, serverIntervals]);

  const candidateSlots = useMemo(
    () => getCandidateSlotsForDay(salonManagers, selectedStylist, selectedDayObj.dayOfWeek),
    [salonManagers, selectedStylist, selectedDayObj.dayOfWeek],
  );

  const isSlotBlocked = (slot: string) =>
    isSlotBlockedByRules({
      slot,
      duration: effectiveDuration,
      date,
      selectedStylist,
      salonCode: code,
      salonManagers,
      bookingsForDate: salonBookingsForDate,
      blockedRanges: data.blockedRanges,
    });

  if (!isReady) {
    return (
      <div className="page-frame">
        <Header active="find" />
        <main className="salon-page nalia-mobile-main">
          <ScreenStatePanel
            kind="loading"
            title="Chargement du salon"
            message="Nous préparons les prestations et les créneaux disponibles."
          />
        </main>
        <Footer />
      </div>
    );
  }

  if (storageError) {
    return (
      <div className="page-frame">
        <Header active="find" />
        <main className="salon-page nalia-mobile-main">
          <ScreenStatePanel
            kind="error"
            title="Impossible d’ouvrir ce salon"
            message={storageError}
            actionLabel="Recharger la page"
            onAction={() => window.location.reload()}
          />
        </main>
        <Footer />
      </div>
    );
  }

  if (!salon) {
    if (lookupState === "loading" || (lookupState === "idle" && code && isOnline)) {
      return (
        <div className="page-frame">
          <Header active="find" />
          <main className="salon-page nalia-mobile-main">
            <ScreenStatePanel
              kind="loading"
              title="Recherche du salon"
              message={`Nous vérifions le code « ${code} »…`}
            />
          </main>
          <Footer />
        </div>
      );
    }
    const isPending = lookupState === "pending";
    const isUnavailable = lookupState === "unavailable";
    const title = !isOnline
      ? "Salon indisponible hors ligne"
      : isPending
        ? `${lookupSalonName || `Salon ${code}`} est en attente de validation`
        : isUnavailable
          ? "Salon temporairement indisponible"
          : `Code « ${code || "—"} » introuvable`;
    const message = !isOnline
      ? "Ce salon n’est pas enregistré sur votre téléphone. Reconnectez-vous pour consulter ses créneaux."
      : isPending
        ? "Ce salon a bien été créé mais n’est pas encore ouvert aux réservations en ligne. Son espace public s’activera dès validation par l’administrateur."
        : isUnavailable
          ? "Ce salon ne reçoit pas de réservations pour le moment. Choisissez un autre salon dans la liste."
          : "Vérifiez le code ou assurez-vous que le salon est bien validé. Vous pouvez aussi choisir un salon dans la liste.";
    return (
      <div className="page-frame">
        <Header active="find" />
        <main className="not-found-salon nalia-mobile-main">
          <OfflineBanner />
          <ScreenStatePanel
            kind={isOnline ? "empty" : "offline"}
            title={title}
            message={message}
            actionLabel="Voir les salons disponibles"
            onAction={() => navigate("/salon")}
          />
        </main>
        <Footer />
      </div>
    );
  }

  const photos = salon.portfolioPhotos;
  const categories = salon.portfolioCategories;
  const visiblePhotos =
    galleryCategory === "Toutes" ? photos : photos.filter(photo => photo.category === galleryCategory);

  const chooseHairstyle = (photo: {
    id: string;
    title: string;
    durationMinutes: number;
    category: string;
    serviceType?: "coiffure" | "maquillage";
    linkedServiceId?: string;
  }) => {
    const linked = photo.linkedServiceId
      ? salon.services.find(s => s.id === photo.linkedServiceId)
      : undefined;
    const effectiveMin = linked?.duration ?? photo.durationMinutes;
    setSelectedHairstyle({ photoId: photo.id, title: photo.title, durationMinutes: effectiveMin });
    setTime("");
    setError("");
    if (linked) {
      setServiceId(linked.id);
    } else {
      const targetCat = photo.serviceType === "maquillage" ? "maquillage" : "coiffure";
      const matchingService = salon.services.find(s => s.category === targetCat) ?? salon.services[0];
      if (matchingService) setServiceId(matchingService.id);
    }
    document.getElementById("booking-panel-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const isBookingSuspended =
    salon.subscriptionExpired === true || salon.canAcceptBookings === false;

  const confirmBooking = async () => {
    if (submitting) return;
    if (isBookingSuspended) {
      setError("Ce salon n’accepte pas de nouvelles réservations pour le moment.");
      return;
    }
    setError("");

    if (!isOnline) {
      setError("Hors ligne. Reconnectez-vous pour confirmer.");
      return;
    }

    if (!service) {
      setError("Choisissez une prestation.");
      document.getElementById("services-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (!time) {
      setError("Choisissez une heure libre.");
      document.getElementById("booking-panel-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (isSlotBlocked(time)) {
      setTime("");
      setError("Ce créneau vient d’être pris. Choisissez-en un autre.");
      return;
    }
    const trimmedName = name.trim();
    const digitsCount = phone.replace(/\D/g, "").length;
    if (trimmedName.length < 2) {
      setEditingContact(true);
      setError("Indiquez votre prénom.");
      document.getElementById("booking-name-input")?.focus();
      return;
    }
    if (digitsCount < 8) {
      setEditingContact(true);
      setError("Numéro invalide (8 chiffres minimum).");
      document.getElementById("booking-phone-input")?.focus();
      return;
    }

    setSubmitting(true);

    const fallbackStylist =
      selectedStylist === "any"
        ? findFirstFreeManager({
            slot: time,
            duration: effectiveDuration,
            date,
            salonCode: salon.code,
            salonManagers,
            bookingsForDate: salonBookingsForDate,
            blockedRanges: data.blockedRanges,
          })
        : selectedStylist;

    let finalServiceLabel = selectedHairstyle ? `${service.name} · ${selectedHairstyle.title}` : service.name;
    let finalDuration = effectiveDuration;
    let finalPrice = service.price;
    let finalStylist = fallbackStylist;
    let finalStaffId = selectedManager?.id;
    let startsAtIso = `${date}T${time}:00.000Z`;
    let endsAtIso = new Date(new Date(startsAtIso).getTime() + finalDuration * 60_000).toISOString();
    const defaultMinutesBefore = data.reminderSettings.minutesBefore ?? Math.max(15, Math.round((data.reminderSettings.hoursBefore || 0.5) * 60));

    let reference = `NL-${makeId()}`;
    let token = `${makeId().toLowerCase()}${makeId().toLowerCase()}${makeId().toLowerCase()}`;

    if (/^\d+$/.test(service.id)) {
      try {
        const created = await trpcClient.booking.create.mutate({
          salonCode: salon.code,
          serviceId: Number(service.id),
          photoId: selectedHairstyle?.photoId,
          date,
          time,
          clientName: trimmedName,
          clientPhone: phone.trim(),
          staffId: selectedStaffId,
          whatsappOptIn,
          reminderMinutesBefore: defaultMinutesBefore,
        });
        reference = created.reference;
        token = created.ticketToken;
        finalStaffId = created.staffId;
        finalStylist = created.stylist;
        finalServiceLabel = created.serviceName;
        finalDuration = created.durationMinutes;
        finalPrice = created.priceXof;
        startsAtIso = created.startsAt;
        endsAtIso = created.endsAt;
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Ce créneau vient d’être pris. Choisissez-en un autre.";
        setError(message);
        setSubmitting(false);
        return;
      }
    }

    const newBooking = {
      id: reference,
      ticketToken: token,
      salonCode: salon.code,
      salonName: salon.name,
      serviceId: service.id,
      serviceName: finalServiceLabel,
      duration: finalDuration,
      price: finalPrice,
      staffId: finalStaffId,
      stylist: finalStylist,
      date,
      time,
      clientName: trimmedName,
      clientPhone: phone.trim(),
      clientOpenId: user?.openId,
      status: "confirmed" as const,
      reminderEnabled: whatsappOptIn,
      whatsappOptIn,
      reminderMinutesBefore: defaultMinutesBefore,
      reminderStatus: whatsappOptIn ? ("scheduled" as const) : ("cancelled" as const),
    };

    setData(prev => ({ ...prev, bookings: [newBooking, ...prev.bookings] }));
    saveGuestContact(trimmedName, phone.trim());
    addNotification({
      title: "Nouveau ticket confirmé",
      body: `${newBooking.clientName} · ${finalServiceLabel} avec ${finalStylist} le ${formatDateFr(date)} à ${time}.`,
      audience: "salon",
      salonCode: salon.code,
      kind: "booking_reminder",
      targetUrl: "/gestion",
    });

    const ticketPayload = {
      reference,
      token,
      salonCode: salon.code,
      salonName: salon.name,
      salonAddress: salon.address || salon.city,
      serviceName: finalServiceLabel,
      duration: finalDuration,
      price: finalPrice,
      staffId: finalStaffId,
      stylist: finalStylist,
      startsAt: startsAtIso,
      endsAt: endsAtIso,
      clientName: trimmedName,
      clientPhone: phone.trim(),
      status: "confirmed",
      savedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(LAST_TICKET_KEY, JSON.stringify(ticketPayload));
      const cacheRaw = localStorage.getItem("nalia-tickets-cache-v1");
      const cache = cacheRaw ? (JSON.parse(cacheRaw) as Record<string, typeof ticketPayload>) : {};
      cache[reference.toUpperCase()] = ticketPayload;
      localStorage.setItem("nalia-tickets-cache-v1", JSON.stringify(cache));
    } catch {
      // ignore storage errors
    }

    setSubmitting(false);
    navigate(`/ticket/${encodeURIComponent(reference)}?token=${encodeURIComponent(token)}`);
  };

  const handleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    confirmBooking();
  };

  const handleStickyAction = () => {
    if (!service) {
      document.getElementById("services-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (!time) {
      document.getElementById("booking-panel-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (name.trim().length < 2) {
      document.getElementById("booking-name-input")?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById("booking-name-input")?.focus();
      return;
    }
    if (phone.replace(/\D/g, "").length < 8) {
      document.getElementById("booking-phone-input")?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById("booking-phone-input")?.focus();
      return;
    }
    confirmBooking();
  };

  const canConfirmNow = Boolean(service && time && name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 8 && isOnline);
  const stickyLabel = !service
    ? "Choisir prestation"
    : !time
      ? "Choisir créneau"
      : !canConfirmNow && !isOnline
        ? "Hors ligne"
        : canConfirmNow
          ? "Confirmer le ticket"
          : "Mes coordonnées";

  const availableSlotCount = candidateSlots.filter(slot => !isSlotBlocked(slot)).length;

  return (
    <div className="page-frame nalia-has-sticky-cta">
      <Header active="find" />
      <main className="salon-page nalia-mobile-main">
        <OfflineBanner />
        <Link href="/salon" className="back-link nalia-touch-link">
          <ArrowLeft size={16} aria-hidden="true" /> Tous les salons
        </Link>

        <div className="salon-hero-banner" aria-label={`Ambiance ${salon.name}`}>
          <img
            src={photos[0]?.imageUrl || "/editorial/hero-salon.jpg"}
            alt={photos[0]?.title || `Intérieur du salon ${salon.name}`}
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
          />
          <div className="salon-hero-banner-scrim" aria-hidden="true" />
        </div>

        <section className="salon-cover">
          <div className={`salon-monogram ${sanitizeSafeUrl(salon.logoUrl) ? "salon-monogram-has-logo" : ""}`}>
            {sanitizeSafeUrl(salon.logoUrl) ? (
              <img
                src={sanitizeSafeUrl(salon.logoUrl)}
                alt={`Logo ${salon.name}`}
                className="salon-logo-img"
              />
            ) : (
              <span aria-hidden="true">{salon.name.slice(0, 1)}</span>
            )}
          </div>
          <div className="salon-cover-copy">
            <span className="eyebrow">Salon validé · {salon.code}</span>
            <h1>{salon.name}</h1>
            <p>
              <MapPin size={16} aria-hidden="true" /> {salon.address || salon.city}
            </p>
          </div>
          <button
            type="button"
            className={`salon-fav-btn nalia-touch-btn ${isFavorite ? "salon-fav-active" : ""}`}
            onClick={handleToggleFavorite}
            aria-pressed={isFavorite}
            title={isFavorite ? "Retirer des favoris" : "Enregistrer ce salon"}
          >
            <Heart size={18} fill={isFavorite ? "currentColor" : "none"} aria-hidden="true" />
            <span>{isFavorite ? "Favori" : "Garder"}</span>
          </button>
        </section>

        <nav className="salon-step-strip" aria-label="Étapes de réservation">
          <button
            type="button"
            className={`salon-step-item ${!service ? "salon-step-active" : "salon-step-done"}`}
            onClick={() => document.getElementById("services-section")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            <span className="salon-step-num">{service ? <Check size={12} aria-hidden="true" /> : "1"}</span>
            <span>Prestation</span>
          </button>
          <span className="salon-step-sep" aria-hidden="true" />
          <button
            type="button"
            className={`salon-step-item ${service && !time ? "salon-step-active" : time ? "salon-step-done" : ""}`}
            onClick={() => document.getElementById("stylist-picker-section")?.scrollIntoView({ behavior: "smooth", block: "center" })}
          >
            <span className="salon-step-num">{time ? <Check size={12} aria-hidden="true" /> : "2"}</span>
            <span>Gérante</span>
          </button>
          <span className="salon-step-sep" aria-hidden="true" />
          <button
            type="button"
            className={`salon-step-item ${service && !time ? "salon-step-active" : time ? "salon-step-done" : ""}`}
            onClick={() => document.getElementById("booking-panel-section")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            <span className="salon-step-num">{time ? <Check size={12} aria-hidden="true" /> : "3"}</span>
            <span>Créneau</span>
          </button>
          <span className="salon-step-sep" aria-hidden="true" />
          <button
            type="button"
            className={`salon-step-item ${canConfirmNow ? "salon-step-active" : ""}`}
            onClick={() => document.getElementById("booking-confirm-btn")?.scrollIntoView({ behavior: "smooth", block: "center" })}
          >
            <span className="salon-step-num">4</span>
            <span>Confirmer</span>
          </button>
        </nav>

        <div className="salon-content">
          <section className="salon-services" id="services-section">
            <div className="section-heading">
              <div>
                <span className="eyebrow">1. Prestation</span>
                <h2>Choisissez votre prestation.</h2>
              </div>
              <span className="small-muted nalia-tabular">
                {visibleServices.length} prestation{visibleServices.length > 1 ? "s" : ""}
              </span>
            </div>
            {salon.description && <p className="salon-desc">{salon.description}</p>}

            <div className="public-gallery-filters" role="group" aria-label="Filtrer les prestations">
              <button
                type="button"
                className={categoryFilter === "all" ? "gallery-filter-active" : ""}
                onClick={() => setCategoryFilter("all")}
              >
                Toutes
              </button>
              <button
                type="button"
                className={categoryFilter === "coiffure" ? "gallery-filter-active" : ""}
                onClick={() => setCategoryFilter("coiffure")}
              >
                Coiffure
              </button>
              <button
                type="button"
                className={categoryFilter === "maquillage" ? "gallery-filter-active" : ""}
                onClick={() => setCategoryFilter("maquillage")}
              >
                Maquillage
              </button>
            </div>

            {visibleServices.length === 0 ? (
              <ScreenStatePanel
                kind="empty"
                title="Aucune prestation dans cette catégorie"
                message="Affichez toutes les prestations pour choisir un créneau."
                actionLabel="Tout afficher"
                onAction={() => setCategoryFilter("all")}
              />
            ) : (
              <div className="service-list">
                {visibleServices.map(item => {
                  const isSelected = service?.id === item.id;
                  return (
                    <button
                      type="button"
                      className={`service-card ${isSelected ? "service-selected" : ""}`}
                      key={item.id}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setServiceId(item.id);
                        setSelectedHairstyle(null);
                        setTime("");
                        setError("");
                      }}
                    >
                      <span className="service-select" aria-hidden="true">
                        {isSelected ? <Check size={16} /> : <span />}
                      </span>
                      <span className="service-copy">
                        <b>{item.name}</b>
                        {item.description && <small>{item.description}</small>}
                        <small className="service-duration nalia-tabular">
                          <Clock3 size={14} aria-hidden="true" /> {formatDuration(item.duration)} ·{" "}
                          {item.category === "maquillage" ? "Maquillage" : "Coiffure"}
                        </small>
                      </span>
                      <span className="service-price nalia-tabular">{formatMoney(item.price)}</span>
                      <ChevronRight size={17} className="service-chevron" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}

            {photos.length > 0 && (
              <section className="hairstyle-gallery" aria-labelledby="hairstyle-gallery-title">
                <div className="hairstyle-gallery-heading">
                  <div>
                    <span className="eyebrow">Modèles & durées</span>
                    <h2 id="hairstyle-gallery-title">Touchez un modèle pour ajuster la durée.</h2>
                  </div>
                  <span className="small-muted nalia-tabular">{photos.length} modèles</span>
                </div>
                <div className="public-gallery-filters" role="group" aria-label="Filtrer les modèles par catégorie">
                  <button
                    type="button"
                    className={galleryCategory === "Toutes" ? "gallery-filter-active" : ""}
                    onClick={() => setGalleryCategory("Toutes")}
                  >
                    Toutes
                  </button>
                  {categories.map(category => (
                    <button
                      type="button"
                      key={category}
                      className={galleryCategory === category ? "gallery-filter-active" : ""}
                      onClick={() => setGalleryCategory(category)}
                    >
                      {category}
                    </button>
                  ))}
                </div>
                <div className="public-photo-grid">
                  {visiblePhotos.map(photo => {
                    const linked = photo.linkedServiceId
                      ? salon.services.find(s => s.id === photo.linkedServiceId)
                      : undefined;
                    const displayDuration = linked?.duration ?? photo.durationMinutes;
                    return (
                      <button
                        type="button"
                        key={photo.id}
                        className={`public-photo-card photo-selectable ${selectedHairstyle?.photoId === photo.id ? "photo-selected" : ""}`}
                        onClick={() => chooseHairstyle(photo)}
                      >
                        <img
                          src={photo.imageUrl}
                          alt={`${photo.title} — ${salon.name}`}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                        <div>
                          <span className="gallery-type-text">
                            {photo.serviceType === "maquillage" ? "Maquillage" : "Coiffure"}
                          </span>
                          <b>{photo.title}</b>
                          <span className="duration-text nalia-tabular">
                            <Clock3 size={13} aria-hidden="true" /> {formatDuration(displayDuration)}
                            {linked ? ` · ${formatMoney(linked.price)}` : ""}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {salon.phone && (
              <div className="salon-contact">
                <Phone size={16} aria-hidden="true" />
                <span>Une question avant de venir ?</span>
                <a className="nalia-touch-link" href={`tel:${salon.phone}`}>
                  {salon.phone}
                </a>
              </div>
            )}
          </section>

          <aside className="booking-panel" id="booking-panel-section">
            <div className="booking-panel-head">
              <span className="eyebrow">2. Créneau & ticket</span>
              <span className="step-counter nalia-tabular">
                {isBookingSuspended ? "Indisponible" : formatDuration(effectiveDuration)}
              </span>
            </div>
            {isBookingSuspended ? (
              <div className="booking-unavailable-card" role="status">
                <span className="booking-unavailable-icon" aria-hidden="true">
                  <Lock size={22} />
                </span>
                <h2>Réservations suspendues</h2>
                <p>
                  Ce salon n’accepte pas de nouvelles réservations pour le moment. Vous pouvez tout de même consulter ses prestations, ses tarifs et sa galerie.
                </p>
                {salon.phone && (
                  <a href={`tel:${salon.phone}`} className="button button-secondary button-wide">
                    <Phone size={16} aria-hidden="true" /> Appeler le salon
                  </a>
                )}
              </div>
            ) : (
            <>
            <h2>Choisissez votre créneau.</h2>
            <p className="nalia-tz-note">Heure locale : Dakar (Africa/Dakar)</p>

            {service && (
              <div className="selected-service">
                <Scissors size={16} aria-hidden="true" />
                <span>{selectedHairstyle ? `${service.name} (${selectedHairstyle.title})` : service.name}</span>
                <b className="nalia-tabular">{formatMoney(service.price)}</b>
              </div>
            )}

            {selectedHairstyle && (
              <button
                type="button"
                className="clear-style-chip nalia-touch-btn"
                onClick={() => setSelectedHairstyle(null)}
              >
                <Sparkles size={14} aria-hidden="true" /> Modèle : {selectedHairstyle.title} (
                {formatDuration(selectedHairstyle.durationMinutes)}) ×
              </button>
            )}

            {salonManagers.length > 0 && (
              <div className="stylist-picker" id="stylist-picker-section">
                <span className="picker-label">
                  <User size={15} aria-hidden="true" /> Gérante
                </span>
                <div className="stylist-chips">
                  <button
                    type="button"
                    className={selectedStaffId === "any" ? "stylist-chip-active" : ""}
                    onClick={() => {
                      setSelectedStaffId("any");
                      setTime("");
                      setError("");
                    }}
                  >
                    Peu importe
                  </button>
                  {salonManagers.map(manager => (
                    <button
                      type="button"
                      key={manager.id}
                      className={selectedStaffId === manager.id ? "stylist-chip-active" : ""}
                      onClick={() => {
                        setSelectedStaffId(manager.id);
                        setTime("");
                        setError("");
                      }}
                    >
                      {manager.name.split(" ")[0]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="date-strip" role="group" aria-label="Choisir une date">
              {days.slice(0, 5).map(day => (
                <button
                  type="button"
                  className={date === day.date ? "date-active" : ""}
                  key={day.date}
                  aria-pressed={date === day.date}
                  onClick={() => {
                    setDate(day.date);
                    setTime("");
                    setError("");
                  }}
                >
                  <small>{day.isToday ? "Auj." : day.isTomorrow ? "Dem." : day.weekday}</small>
                  <b className="nalia-tabular">{day.number}</b>
                  <small>{day.month}</small>
                </button>
              ))}
            </div>

            {candidateSlots.length === 0 ? (
              <div className="select-prompt" role="status">
                Aucun créneau ouvert ce jour pour cette gérante. Choisissez un autre jour ou « Première libre ».
              </div>
            ) : availableSlotCount === 0 ? (
              <div className="select-prompt" role="status">
                Tous les créneaux du {formatDateFr(date)} sont pris. Choisissez un autre jour.
              </div>
            ) : (
              <div className="time-grid" role="group" aria-label="Choisir un créneau horaire">
                {candidateSlots.map(timeOption => {
                  const unavailable = isSlotBlocked(timeOption);
                  return (
                    <button
                      type="button"
                      key={timeOption}
                      disabled={unavailable}
                      aria-pressed={time === timeOption}
                      className={`nalia-tabular ${time === timeOption ? "time-active" : ""}`}
                      onClick={() => {
                        setTime(timeOption);
                        setError("");
                      }}
                    >
                      {timeOption}
                    </button>
                  );
                })}
              </div>
            )}

            <form className="booking-form" onSubmit={handleFormSubmit} noValidate>
              {!editingContact && name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 8 ? (
                <div className="nalia-recap-box flex items-center justify-between gap-3">
                  <div>
                    <span className="eyebrow">Mémorisé sur cet appareil</span>
                    <div className="text-sm font-semibold">{name.trim()} · {phone.trim()}</div>
                  </div>
                  <button
                    type="button"
                    className="button button-quiet button-small"
                    onClick={() => setEditingContact(true)}
                  >
                    Modifier
                  </button>
                </div>
              ) : (
                <>
                  <label htmlFor="booking-name-input">
                    Votre prénom
                    <input
                      id="booking-name-input"
                      required
                      autoComplete="given-name"
                      placeholder="Ex. Aminata"
                      value={name}
                      onChange={event => {
                        setName(event.target.value);
                        if (error) setError("");
                      }}
                    />
                  </label>
                  <label htmlFor="booking-phone-input">
                    Votre téléphone
                    <input
                      id="booking-phone-input"
                      required
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="77 000 00 00"
                      value={phone}
                      onChange={event => {
                        setPhone(event.target.value);
                        if (error) setError("");
                      }}
                    />
                  </label>
                </>
              )}
              <label className="nalia-reminder-optin">
                <input
                  type="checkbox"
                  checked={whatsappOptIn}
                  onChange={event => setWhatsappOptIn(event.target.checked)}
                />
                <span>
                  Recevoir un rappel automatique{" "}
                  <b>{(data.reminderSettings.minutesBefore ?? 30) < 60 ? `${data.reminderSettings.minutesBefore ?? 30} min` : `${Math.round((data.reminderSettings.minutesBefore ?? 30) / 60)} h`} avant</b>{" "}
                  (notification NALIA &amp; WhatsApp)
                </span>
              </label>
              {error && (
                <p className="form-message nalia-error-box" role="alert">
                  {error}
                </p>
              )}
              {service && (
                <div className="nalia-recap-box" aria-label="Récapitulatif">
                  <span className="eyebrow">Avant de confirmer</span>
                  <div>
                    <span>{selectedHairstyle ? `${service.name} · ${selectedHairstyle.title}` : service.name}</span>
                    <b className="nalia-tabular">{formatMoney(service.price)}</b>
                  </div>
                  <small className="nalia-tabular">
                    Durée : {formatDuration(effectiveDuration)}
                    {time && endTimeLabel
                      ? ` · ${formatDateFr(date)} de ${time} à ${endTimeLabel}`
                      : " · Choisissez une heure"}
                    {` · ${selectedStylist === "any" ? "Peu importe (1re libre)" : selectedStylist}`}
                  </small>
                </div>
              )}
              <button
                id="booking-confirm-btn"
                className="button button-primary button-wide nalia-desktop-confirm"
                type="submit"
                disabled={submitting || !service}
              >
                {submitting ? "Création du ticket…" : "Confirmer"}
                <ArrowRight size={17} aria-hidden="true" />
              </button>
              <p className="privacy-note">
                Aucun compte requis · Code PIN proposé après réservation · Ticket QR lisible hors ligne.
              </p>
            </form>
            </>
            )}
          </aside>
        </div>
      </main>

      {/* Single thumb-reach primary CTA bar for mobile screens */}
      {!isBookingSuspended && (
      <div className="nalia-sticky-cta-bar" role="region" aria-label="Action principale de réservation">
        <div className="nalia-sticky-cta-summary">
          <b>{service ? formatMoney(service.price) : "Réservation"}</b>
          <span>
            {time && endTimeLabel
              ? `${time} → ${endTimeLabel} · ${formatDuration(effectiveDuration)}`
              : service
                ? formatDuration(effectiveDuration)
                : "Sans compte"}
          </span>
        </div>
        <button
          type="button"
          className="button button-primary nalia-sticky-cta-btn"
          onClick={handleStickyAction}
          disabled={submitting}
        >
          <span>{submitting ? "Création…" : stickyLabel}</span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
      )}

      <Footer hideMobileNav />
    </div>
  );
}
