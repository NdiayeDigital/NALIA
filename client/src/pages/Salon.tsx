import { useMemo, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { ArrowLeft, ArrowRight, Check, Clock3, Heart, MapPin, Phone, QrCode, Scissors, Search, ShieldCheck, Sparkles, User } from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { useAuthSession } from "@/contexts/AuthContext";
import QrScannerModal, { extractSalonCodeFromQr } from "@/components/QrScannerModal";
import { readClientProfile, toggleFavoriteSalon } from "@/lib/clientProfile";
import { DEFAULT_SLOTS, formatDuration, formatMoney, LAST_TICKET_KEY, makeId, useDemo } from "@/lib/demoStore";

export function SalonSearch() {
  const { data } = useDemo();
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
      <main className="search-page">
        <Link href="/" className="back-link"><ArrowLeft size={15} /> Accueil</Link>

        <section className="search-hero-box">
          <span className="eyebrow">Trouver un salon ou un coiffeur</span>
          <h1>Réservez en <em>3 secondes.</em></h1>
          <p>Recherchez par nom, coiffeur, ville ou code — ou scannez directement le QR code affiché au salon.</p>

          <form onSubmit={handleSubmit} className="smart-search-form">
            <div className="smart-search-input">
              <Search size={19} />
              <input
                aria-label="Rechercher un salon"
                placeholder="Nom du salon, coiffeur, ville ou code"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <button type="submit" className="button button-primary button-small">Chercher</button>
            </div>
            <button
              type="button"
              className="button button-secondary scan-salon-btn"
              onClick={() => setScannerOpen(true)}
            >
              <QrCode size={18} /> Scanner le QR code du salon
            </button>
          </form>
        </section>

        <section className="salon-directory" aria-label="Salons disponibles">
          <div className="directory-head">
            <h2>{query.trim() ? `Résultats (${filteredSalons.length})` : "Salons disponibles"}</h2>
            <span className="small-muted">Appuyez sur un salon pour réserver</span>
          </div>

          {filteredSalons.length === 0 ? (
            <div className="admin-empty">
              {approvedSalons.length === 0 ? (
                <>
                  <p>Aucun salon validé n’est encore publié.</p>
                  <Link href="/inscrire" className="button button-primary button-small">Inscrire le premier salon</Link>
                </>
              ) : (
                <>
                  <p>Aucun salon trouvé pour « {query} ».</p>
                  <button type="button" className="button button-secondary button-small" onClick={() => setQuery("")}>Voir tous les salons</button>
                </>
              )}
            </div>
          ) : (
            <div className="directory-grid">
              {filteredSalons.map(salon => {
                const managers = data.managers.filter(m => m.salonCode === salon.code);
                const hasHair = salon.services.some(s => s.category === "coiffure");
                const hasMakeup = salon.services.some(s => s.category === "maquillage");
                const cover = salon.portfolioPhotos[0]?.imageUrl;
                return (
                  <Link key={salon.id} href={`/salon/${encodeURIComponent(salon.code)}`} className="directory-card">
                    <div className="directory-photo">
                      {cover ? <img src={cover} alt={salon.name} loading="lazy" /> : <Scissors size={28} />}
                      <span className="directory-code">{salon.code}</span>
                    </div>
                    <div className="directory-body">
                      <h3>{salon.name}</h3>
                      <p className="directory-loc"><MapPin size={13} /> {salon.address || salon.city}</p>
                      <div className="directory-tags">
                        {hasHair && <span>Coiffure</span>}
                        {hasMakeup && <span>Maquillage</span>}
                        {managers.length > 0 && <span>{managers.length} coiffeur{managers.length > 1 ? "s" : ""}</span>}
                      </div>
                      <span className="directory-cta">Réserver <ArrowRight size={14} /></span>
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

function nextDays() {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + i);
    return {
      date: date.toISOString().slice(0, 10),
      dayOfWeek: date.getDay(),
      weekday: new Intl.DateTimeFormat("fr-FR", { weekday: "short" }).format(date).replace(".", ""),
      number: date.getDate(),
      month: new Intl.DateTimeFormat("fr-FR", { month: "short" }).format(date).replace(".", ""),
    };
  });
}

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function SalonPublic() {
  const [, params] = useRoute("/salon/:code");
  const code = decodeURIComponent(params?.code ?? "").toUpperCase();
  const [, navigate] = useLocation();
  const { data, setData, addNotification } = useDemo();
  const { isAuthenticated, user } = useAuthSession();

  const salon = useMemo(
    () => data.salons.find(item => item.code.toUpperCase() === code && item.status === "approved"),
    [data.salons, code],
  );
  const salonManagers = useMemo(
    () => data.managers.filter(m => m.salonCode.toUpperCase() === code),
    [data.managers, code],
  );

  const days = useMemo(() => nextDays(), []);
  const [serviceId, setServiceId] = useState("");
  const [selectedHairstyle, setSelectedHairstyle] = useState<{ title: string; durationMinutes: number } | null>(null);
  const [selectedStylist, setSelectedStylist] = useState<string>("any");
  const [categoryFilter, setCategoryFilter] = useState<"all" | "coiffure" | "maquillage">("all");
  const [date, setDate] = useState(days[0].date);
  const [time, setTime] = useState("");
  const savedProfile = useMemo(() => readClientProfile(user?.openId), [user?.openId]);
  const [name, setName] = useState(savedProfile?.fullName || user?.name || "");
  const [phone, setPhone] = useState(savedProfile?.phone || user?.phone || "");
  const [error, setError] = useState("");
  const [galleryCategory, setGalleryCategory] = useState("Toutes");
  const [favCodes, setFavCodes] = useState<string[]>(() => savedProfile?.favoriteSalonCodes ?? []);
  const isFavorite = favCodes.includes(code);

  const handleToggleFavorite = () => {
    if (!user) {
      navigate(`/connexion?next=${encodeURIComponent(`/salon/${code}`)}`);
      return;
    }
    const updated = toggleFavoriteSalon(user.openId, code);
    setFavCodes(updated);
  };

  const visibleServices = useMemo(() => {
    if (!salon) return [];
    if (categoryFilter === "all") return salon.services;
    return salon.services.filter(item => item.category === categoryFilter);
  }, [salon, categoryFilter]);

  const service = salon?.services.find(s => s.id === serviceId) ?? salon?.services[0];
  const effectiveDuration = selectedHairstyle?.durationMinutes ?? service?.duration ?? 60;

  const selectedDayObj = days.find(d => d.date === date) ?? days[0];

  const salonBookingsForDate = useMemo(
    () => data.bookings.filter(b => b.salonCode === code && b.date === date && b.status !== "cancelled"),
    [data.bookings, code, date],
  );

  // Union of slots available for chosen manager (or any manager working that day)
  const candidateSlots = useMemo(() => {
    const activeManagers = selectedStylist === "any"
      ? salonManagers.filter(m => m.availableDays.includes(selectedDayObj.dayOfWeek))
      : salonManagers.filter(m => m.name === selectedStylist && m.availableDays.includes(selectedDayObj.dayOfWeek));

    if (activeManagers.length === 0) {
      return selectedStylist === "any" ? DEFAULT_SLOTS : [];
    }
    const slotSet = new Set<string>();
    activeManagers.forEach(m => m.availableSlots.forEach(slot => slotSet.add(slot)));
    return Array.from(slotSet).sort();
  }, [salonManagers, selectedStylist, selectedDayObj.dayOfWeek]);

  const isSlotBlocked = (slot: string) => {
    const startMin = toMinutes(slot);
    const endMin = startMin + effectiveDuration;

    // Block past slots today
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    if (date === todayIso) {
      const nowMin = now.getHours() * 60 + now.getMinutes();
      if (startMin <= nowMin) return true;
    }

    const targets = selectedStylist === "any"
      ? salonManagers.filter(m => m.availableDays.includes(selectedDayObj.dayOfWeek) && m.availableSlots.includes(slot))
      : salonManagers.filter(m => m.name === selectedStylist);

    if (targets.length === 0) {
      return salonBookingsForDate.some(b => {
        const bs = toMinutes(b.time);
        const be = bs + b.duration;
        return startMin < be && endMin > bs;
      });
    }

    // Slot is blocked only if ALL candidate managers are busy during [startMin, endMin]
    return targets.every(manager =>
      salonBookingsForDate.some(b => {
        if (b.stylist !== manager.name) return false;
        const bs = toMinutes(b.time);
        const be = bs + b.duration;
        return startMin < be && endMin > bs;
      }),
    );
  };

  if (!salon) {
    return (
      <div className="page-frame">
        <Header active="find" />
        <main className="not-found-salon">
          <div className="empty-mark"><Search size={24} /></div>
          <span className="eyebrow">Salon introuvable</span>
          <h1>Ce code n’a pas encore de fauteuil.</h1>
          <p>Le code peut être incorrect, ou le salon attend encore sa validation.</p>
          <Link className="button button-primary" href="/salon">Voir les salons disponibles <ArrowRight size={16} /></Link>
        </main>
        <Footer />
      </div>
    );
  }

  const photos = salon.portfolioPhotos;
  const categories = salon.portfolioCategories;
  const visiblePhotos = galleryCategory === "Toutes" ? photos : photos.filter(photo => photo.category === galleryCategory);

  const chooseHairstyle = (photo: { title: string; durationMinutes: number; category: string; serviceType?: "coiffure" | "maquillage"; linkedServiceId?: string }) => {
    const linked = photo.linkedServiceId ? salon.services.find(s => s.id === photo.linkedServiceId) : undefined;
    const effectiveMin = linked?.duration ?? photo.durationMinutes;
    setSelectedHairstyle({ title: photo.title, durationMinutes: effectiveMin });
    setTime("");
    if (linked) {
      setServiceId(linked.id);
    } else {
      const targetCat = photo.serviceType === "maquillage" ? "maquillage" : "coiffure";
      const matchingService = salon.services.find(s => s.category === targetCat) ?? salon.services[0];
      if (matchingService) setServiceId(matchingService.id);
    }
    document.getElementById("booking-panel-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const book = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isAuthenticated || !user) {
      navigate(`/connexion?next=${encodeURIComponent(`/salon/${code}`)}`);
      return;
    }
    if (!service || !time) {
      setError("Choisissez une prestation et un créneau disponible.");
      return;
    }
    if (name.trim().length < 2 || phone.trim().length < 8) {
      setError("Indiquez votre nom et un numéro de téléphone valide.");
      return;
    }

    // Resolve actual stylist when client chose "any"
    let assignedStylist = selectedStylist;
    if (assignedStylist === "any") {
      const startMin = toMinutes(time);
      const endMin = startMin + effectiveDuration;
      const freeManager = salonManagers.find(m =>
        m.availableDays.includes(selectedDayObj.dayOfWeek) &&
        m.availableSlots.includes(time) &&
        !salonBookingsForDate.some(b => b.stylist === m.name && startMin < toMinutes(b.time) + b.duration && endMin > toMinutes(b.time)),
      );
      assignedStylist = freeManager?.name ?? salonManagers[0]?.name ?? "Équipe du salon";
    }

    const reference = `NL-${makeId()}`;
    const token = `${makeId().toLowerCase()}${makeId().toLowerCase()}${makeId().toLowerCase()}`;
    const serviceLabel = selectedHairstyle ? `${service.name} · ${selectedHairstyle.title}` : service.name;

    const newBooking = {
      id: reference,
      ticketToken: token,
      salonCode: salon.code,
      salonName: salon.name,
      serviceId: service.id,
      serviceName: serviceLabel,
      duration: effectiveDuration,
      price: service.price,
      stylist: assignedStylist,
      date,
      time,
      clientName: name.trim(),
      clientPhone: phone.trim(),
      clientOpenId: user.openId,
      status: "confirmed" as const,
    };

    setData(prev => ({ ...prev, bookings: [newBooking, ...prev.bookings] }));
    addNotification({
      title: "Nouvelle réservation",
      body: `${newBooking.clientName} · ${serviceLabel} avec ${assignedStylist} le ${date} à ${time}.`,
      audience: "salon",
      salonCode: salon.code,
      kind: "booking_reminder",
      targetUrl: "/gestion",
    });

    try {
      localStorage.setItem(LAST_TICKET_KEY, JSON.stringify({
        reference,
        token,
        salonCode: salon.code,
        salonName: salon.name,
        salonAddress: salon.address || salon.city,
        serviceName: serviceLabel,
        duration: effectiveDuration,
        price: service.price,
        stylist: assignedStylist,
        startsAt: `${date}T${time}:00.000Z`,
        endsAt: new Date(new Date(`${date}T${time}:00.000Z`).getTime() + effectiveDuration * 60_000).toISOString(),
        clientName: name.trim(),
        clientPhone: phone.trim(),
        status: "confirmed",
        savedAt: new Date().toISOString(),
      }));
    } catch {
      // ignore storage errors
    }

    navigate(`/ticket/${encodeURIComponent(reference)}?token=${encodeURIComponent(token)}`);
  };

  return (
    <div className="page-frame">
      <Header active="find" />
      <main className="salon-page">
        <Link href="/salon" className="back-link"><ArrowLeft size={15} /> Tous les salons</Link>
        <section className="salon-cover">
          <div className="salon-monogram">{salon.name.slice(0, 1)}</div>
          <div className="salon-cover-copy">
            <span className="eyebrow">SALON VALIDÉ · {salon.code}</span>
            <h1>{salon.name}</h1>
            <p><MapPin size={15} />{salon.address || salon.city}</p>
          </div>
          <button
            type="button"
            className={`salon-fav-btn ${isFavorite ? "salon-fav-active" : ""}`}
            onClick={handleToggleFavorite}
            aria-pressed={isFavorite}
            title={isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"}
          >
            <Heart size={16} fill={isFavorite ? "currentColor" : "none"} />
            <span>{isFavorite ? "Favori" : "Enregistrer"}</span>
          </button>
        </section>

        {photos.length > 0 && (
          <section className="hairstyle-gallery" aria-labelledby="hairstyle-gallery-title">
            <div className="hairstyle-gallery-heading">
              <div>
                <span className="eyebrow">COIFFURES & DURÉES ESTIMÉES</span>
                <h2 id="hairstyle-gallery-title">Choisissez un modèle pour ajuster le créneau.</h2>
              </div>
              <span className="small-muted">{photos.length} modèles</span>
            </div>
            <div className="public-gallery-filters" role="group" aria-label="Filtrer les coiffures par catégorie">
              <button className={galleryCategory === "Toutes" ? "gallery-filter-active" : ""} onClick={() => setGalleryCategory("Toutes")}>Toutes</button>
              {categories.map(category => (
                <button key={category} className={galleryCategory === category ? "gallery-filter-active" : ""} onClick={() => setGalleryCategory(category)}>{category}</button>
              ))}
            </div>
            <div className="public-photo-grid">
              {visiblePhotos.map(photo => {
                const linked = photo.linkedServiceId ? salon.services.find(s => s.id === photo.linkedServiceId) : undefined;
                const displayDuration = linked?.duration ?? photo.durationMinutes;
                return (
                  <button
                    type="button"
                    key={photo.id}
                    className={`public-photo-card photo-selectable ${selectedHairstyle?.title === photo.title ? "photo-selected" : ""}`}
                    onClick={() => chooseHairstyle(photo)}
                  >
                    <img src={photo.imageUrl} alt={`${photo.title} — ${salon.name}`} loading="lazy" />
                    <div>
                      <span className="gallery-type-chip">{photo.serviceType === "maquillage" ? "Maquillage" : "Coiffure"}</span>
                      <b>{photo.title}</b>
                      <span className="duration-chip">
                        <Clock3 size={11} /> {formatDuration(displayDuration)}
                        {linked ? ` · ${formatMoney(linked.price)}` : ""}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <div className="salon-content">
          <section className="salon-services">
            <div className="section-heading">
              <div><span className="eyebrow">Le menu du salon</span><h2>Une prestation pour vous.</h2></div>
              <span className="small-muted">{visibleServices.length} prestations</span>
            </div>
            <p className="salon-desc">{salon.description}</p>
            <div className="public-gallery-filters" role="group" aria-label="Filtrer les prestations" style={{ marginBottom: 14 }}>
              <button type="button" className={categoryFilter === "all" ? "gallery-filter-active" : ""} onClick={() => setCategoryFilter("all")}>Toutes</button>
              <button type="button" className={categoryFilter === "coiffure" ? "gallery-filter-active" : ""} onClick={() => setCategoryFilter("coiffure")}>Coiffure</button>
              <button type="button" className={categoryFilter === "maquillage" ? "gallery-filter-active" : ""} onClick={() => setCategoryFilter("maquillage")}>Maquillage</button>
            </div>
            <div className="service-list">
              {visibleServices.map(item => {
                const isSelected = service?.id === item.id;
                return (
                  <button
                    type="button"
                    className={`service-card ${isSelected ? "service-selected" : ""}`}
                    key={item.id}
                    onClick={() => {
                      setServiceId(item.id);
                      setSelectedHairstyle(null);
                      setTime("");
                      setError("");
                    }}
                  >
                    <span className="service-select">{isSelected ? <Check size={14} /> : <span />}</span>
                    <span className="service-copy">
                      <b>{item.name}</b>
                      <small>{item.description}</small>
                      <small className="service-duration"><Clock3 size={12} /> {formatDuration(item.duration)} · {item.category === "maquillage" ? "Maquillage" : "Coiffure"}</small>
                    </span>
                    <span className="service-price">{formatMoney(item.price)}</span>
                  </button>
                );
              })}
            </div>
            <div className="salon-contact">
              <Phone size={15} />
              <span>Une question avant de réserver ?</span>
              <a href={`tel:${salon.phone}`}>{salon.phone || "Contacter le salon"}</a>
            </div>
          </section>

          <aside className="booking-panel" id="booking-panel-section">
            <div className="booking-panel-head">
              <span className="eyebrow">Réservation</span>
              <span className="step-counter">{formatDuration(effectiveDuration)}</span>
            </div>
            <h2>Choisissez votre moment.</h2>

            {service && (
              <div className="selected-service">
                <Scissors size={15} />
                <span>{selectedHairstyle ? `${service.name} (${selectedHairstyle.title})` : service.name}</span>
                <b>{formatMoney(service.price)}</b>
              </div>
            )}

            {selectedHairstyle && (
              <button type="button" className="clear-style-chip" onClick={() => setSelectedHairstyle(null)}>
                <Sparkles size={12} /> Modèle : {selectedHairstyle.title} ({formatDuration(selectedHairstyle.durationMinutes)}) ×
              </button>
            )}

            {salonManagers.length > 0 && (
              <div className="stylist-picker">
                <span className="picker-label"><User size={13} /> Votre coiffeur / gérant</span>
                <div className="stylist-chips">
                  <button
                    type="button"
                    className={selectedStylist === "any" ? "stylist-chip-active" : ""}
                    onClick={() => { setSelectedStylist("any"); setTime(""); }}
                  >
                    Première disponible
                  </button>
                  {salonManagers.map(manager => (
                    <button
                      type="button"
                      key={manager.id}
                      className={selectedStylist === manager.name ? "stylist-chip-active" : ""}
                      onClick={() => { setSelectedStylist(manager.name); setTime(""); }}
                    >
                      {manager.name.split(" ")[0]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="date-strip">
              {days.slice(0, 5).map(day => (
                <button
                  type="button"
                  className={date === day.date ? "date-active" : ""}
                  key={day.date}
                  onClick={() => { setDate(day.date); setTime(""); }}
                >
                  <small>{day.weekday}</small>
                  <b>{day.number}</b>
                  <small>{day.month}</small>
                </button>
              ))}
            </div>

            {candidateSlots.length === 0 ? (
              <div className="select-prompt">Aucun créneau ouvert ce jour pour ce coiffeur. Choisissez un autre jour ou « Première disponible ».</div>
            ) : (
              <div className="time-grid">
                {candidateSlots.map(timeOption => {
                  const unavailable = isSlotBlocked(timeOption);
                  return (
                    <button
                      type="button"
                      key={timeOption}
                      disabled={unavailable}
                      className={time === timeOption ? "time-active" : ""}
                      onClick={() => { setTime(timeOption); setError(""); }}
                    >
                      {timeOption}
                    </button>
                  );
                })}
              </div>
            )}

            {!isAuthenticated ? (
              <div className="inline-otp-gate">
                <ShieldCheck size={18} />
                <div>
                  <b>Compte vérifié requis</b>
                  <p>Connectez-vous ou inscrivez-vous par OTP (e-mail ou téléphone) pour confirmer ce rendez-vous.</p>
                </div>
                <Link href={`/connexion?next=${encodeURIComponent(`/salon/${salon.code}`)}`} className="button button-primary button-wide">
                  Vérifier mon compte (OTP) <ArrowRight size={16} />
                </Link>
              </div>
            ) : (
              <form className="booking-form" onSubmit={book}>
                <label>Votre nom<input required placeholder="Prénom et nom" value={name} onChange={event => setName(event.target.value)} /></label>
                <label>Votre téléphone<input required type="tel" placeholder="+221 77 000 00 00" value={phone} onChange={event => setPhone(event.target.value)} /></label>
                {error && <span className="form-message">{error}</span>}
                <button className="button button-primary button-wide" type="submit" disabled={!service || !time}>
                  Confirmer mon rendez-vous <ArrowRight size={16} />
                </button>
                <p className="privacy-note">Votre ticket QR sera enregistré immédiatement sur votre téléphone.</p>
              </form>
            )}
          </aside>
        </div>
      </main>
      <Footer />
    </div>
  );
}
