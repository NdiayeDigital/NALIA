import { useMemo, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { ArrowLeft, ArrowRight, Check, Clock3, MapPin, Phone, Scissors, Search, Star } from "lucide-react";
import { DemoNote, Footer, Header } from "@/components/Site";
import { formatMoney } from "@/lib/demoStore";
import { trpc } from "@/lib/trpc";

export function SalonSearch() {
  const [code, setCode] = useState("");
  const [, navigate] = useLocation();
  const [message, setMessage] = useState("");
  const search = (event: React.FormEvent) => {
    event.preventDefault();
    const value = code.trim().toUpperCase();
    if (value) navigate(`/salon/${encodeURIComponent(value)}`);
    else setMessage("Entrez le code partagé par votre salon.");
  };
  return <div className="page-frame"><Header active="find"/><main className="search-page"><Link href="/" className="back-link"><ArrowLeft size={15}/> Accueil</Link><div className="search-card"><div className="search-card-art"><div className="search-qr"><Search size={30}/></div><span className="eyebrow">Directement chez votre salon</span><h1>Un code.<br/><em>Et c’est parti.</em></h1><p>Votre salon vous a donné un code ? Entrez-le ici pour voir ses prestations et choisir votre créneau.</p><div className="search-example"><span>CODE EXEMPLE</span><b>NIA247</b><small>La Maison Nia, à Dakar</small></div></div><div className="search-card-form"><span className="eyebrow">Trouver un salon</span><h2>Quel est son code ?</h2><p>Le code est généralement indiqué sur la page ou le compte du salon.</p><form onSubmit={search}><label htmlFor="salon-code">Code du salon</label><div className="big-code-input"><Scissors size={18}/><input id="salon-code" autoCapitalize="characters" autoComplete="off" placeholder="Ex. NIA247" value={code} onChange={event => { setCode(event.target.value); setMessage(""); }}/><button type="submit" aria-label="Chercher"><ArrowRight size={19}/></button></div>{message && <div className="form-message">{message}</div>}<button className="button button-primary button-wide" type="submit">Continuer <ArrowRight size={16}/></button></form><div className="search-help">Pas encore de code ? <Link href="/">Demandez-le à votre salon</Link></div><DemoNote/></div></div></main><Footer/></div>;
}

const availableTimes = ["09:00", "09:45", "10:30", "11:15", "13:00", "14:30", "16:00"];
function nextDays() {
  return Array.from({ length: 5 }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() + i);
    return {
      date: date.toISOString().slice(0, 10),
      weekday: new Intl.DateTimeFormat("fr-FR", { weekday: "short" }).format(date).replace(".", ""),
      number: date.getDate(),
      month: new Intl.DateTimeFormat("fr-FR", { month: "short" }).format(date).replace(".", ""),
    };
  });
}

function isSlotUnavailable(
  date: string,
  time: string,
  durationMinutes: number,
  intervals: Array<{ startsAt: string; endsAt: string }>,
) {
  const startMs = new Date(`${date}T${time}:00.000Z`).getTime();
  if (Number.isNaN(startMs)) return true;
  if (startMs < Date.now() - 60_000) return true;
  const endMs = startMs + durationMinutes * 60_000;
  return intervals.some(interval => {
    const existingStart = new Date(interval.startsAt).getTime();
    const existingEnd = new Date(interval.endsAt).getTime();
    return existingStart < endMs && existingEnd > startMs;
  });
}

export function SalonPublic() {
  const [, params] = useRoute("/salon/:code");
  const code = decodeURIComponent(params?.code ?? "").toUpperCase();
  const [, navigate] = useLocation();
  const salonQuery = trpc.publicSalon.byCode.useQuery({ code }, { retry: false });
  const salon = salonQuery.data;
  const [serviceId, setServiceId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | "coiffure" | "maquillage">("all");
  const [date, setDate] = useState(nextDays()[0].date);
  const [time, setTime] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [galleryCategory, setGalleryCategory] = useState("Toutes");

  const visibleServices = useMemo(() => {
    if (!salon) return [];
    if (categoryFilter === "all") return salon.services;
    return salon.services.filter(item => item.category === categoryFilter);
  }, [salon, categoryFilter]);

  const service = salon?.services.find(s => String(s.id) === serviceId);
  const dayStart = new Date(`${date}T00:00:00.000Z`).toISOString();
  const dayEnd = new Date(`${date}T23:59:59.999Z`).toISOString();
  const intervalsQuery = trpc.publicSalon.reservedIntervals.useQuery(
    { code, from: dayStart, to: dayEnd },
    { enabled: Boolean(salon), retry: false },
  );
  const intervals = intervalsQuery.data ?? [];
  const photos: Array<{ id: string; title: string; category: string; imageUrl: string }> = [];
  const categories: string[] = [];
  const bookingMutation = trpc.booking.create.useMutation();
  const visiblePhotos = galleryCategory === "Toutes" ? photos : photos.filter(photo => photo.category === galleryCategory);

  if (salonQuery.isLoading) {
    return <div className="page-frame"><Header active="find"/><main className="not-found-salon"><span className="eyebrow">Chargement</span><h1>Ouverture du salon…</h1></main><Footer/></div>;
  }

  if (!salon) return <div className="page-frame"><Header active="find"/><main className="not-found-salon"><div className="empty-mark"><Search size={24}/></div><span className="eyebrow">Salon introuvable</span><h1>Ce code n’a pas encore de fauteuil.</h1><p>Le code peut être incorrect, ou le salon attend encore sa validation.</p><Link className="button button-primary" href="/salon">Réessayer un code <ArrowRight size={16}/></Link></main><Footer/></div>;

  const book = (event: React.FormEvent) => {
    event.preventDefault();
    if (!service || !time) { setError("Choisissez une prestation et un créneau disponible."); return; }
    setError("");
    bookingMutation.mutate(
      { salonCode: salon.code, serviceId: service.id, date, time, clientName: name.trim(), clientPhone: phone.trim() },
      {
        onSuccess: result => navigate(`/ticket/${result.reference}?token=${encodeURIComponent(result.ticketToken)}`),
        onError: mutationError => setError(mutationError.message),
      },
    );
  };

  return <div className="page-frame"><Header active="find"/><main className="salon-page">
    <Link href="/salon" className="back-link"><ArrowLeft size={15}/> Changer de code</Link>
    <section className="salon-cover"><div className="salon-monogram">{salon.name.slice(0, 1)}</div><div><span className="eyebrow">SALON SÉLECTIONNÉ · {salon.code}</span><h1>{salon.name}</h1><p><MapPin size={15}/>{salon.address || salon.city}</p></div><div className="salon-rating"><Star size={15} fill="currentColor"/> 4,9 <span>(48 avis)</span></div></section>
    {photos.length > 0 && <section className="hairstyle-gallery" aria-labelledby="hairstyle-gallery-title"><div className="hairstyle-gallery-heading"><div><span className="eyebrow">LE CATALOGUE DU SALON</span><h2 id="hairstyle-gallery-title">Des idées pour votre prochaine coiffure.</h2></div><span className="small-muted">{photos.length} styles</span></div><div className="public-gallery-filters" role="group" aria-label="Filtrer les coiffures par catégorie"><button className={galleryCategory === "Toutes" ? "gallery-filter-active" : ""} onClick={() => setGalleryCategory("Toutes")}>Toutes</button>{categories.map(category => <button key={category} className={galleryCategory === category ? "gallery-filter-active" : ""} onClick={() => setGalleryCategory(category)}>{category}</button>)}</div><div className="public-photo-grid">{visiblePhotos.map(photo => <article className="public-photo-card" key={photo.id}><img src={photo.imageUrl} alt={`${photo.title} — ${salon.name}`} loading="lazy"/><div><b>{photo.title}</b><span>{photo.category}</span></div></article>)}</div><p className="gallery-public-note">Photos de démonstration — les images du salon peuvent être remplacées dans son espace de gestion.</p></section>}
    <div className="salon-content"><section className="salon-services"><div className="section-heading"><div><span className="eyebrow">Le menu du salon</span><h2>Une prestation pour vous.</h2></div><span className="small-muted">{visibleServices.length} prestations</span></div><p className="salon-desc">{salon.description}</p>
      <div className="public-gallery-filters" role="group" aria-label="Filtrer les prestations par activité" style={{ marginBottom: 14 }}>
        <button type="button" className={categoryFilter === "all" ? "gallery-filter-active" : ""} onClick={() => setCategoryFilter("all")}>Toutes</button>
        <button type="button" className={categoryFilter === "coiffure" ? "gallery-filter-active" : ""} onClick={() => setCategoryFilter("coiffure")}>Coiffure</button>
        <button type="button" className={categoryFilter === "maquillage" ? "gallery-filter-active" : ""} onClick={() => setCategoryFilter("maquillage")}>Maquillage</button>
      </div>
      <div className="service-list">{visibleServices.map(item => <button type="button" className={`service-card ${serviceId === String(item.id) ? "service-selected" : ""}`} key={item.id} onClick={() => { setServiceId(String(item.id)); setTime(""); setError(""); }}><span className="service-select">{serviceId === String(item.id) ? <Check size={14}/> : <span/>}</span><span className="service-copy"><b>{item.name}</b><small>{item.description}</small><small className="service-duration"><Clock3 size={12}/> {item.duration} min · {item.category === "maquillage" ? "Maquillage" : "Coiffure"}</small></span><span className="service-price">{formatMoney(item.price)}</span></button>)}</div><div className="salon-contact"><Phone size={15}/><span>Une question avant de réserver ?</span><a href={`tel:${salon.phone}`}>{salon.phone || "Contacter le salon"}</a></div></section>
      <aside className="booking-panel"><div className="booking-panel-head"><span className="eyebrow">Réservation</span><span className="step-counter">01 — 03</span></div><h2>Choisissez votre moment.</h2>{service ? <div className="selected-service"><Scissors size={15}/><span>{service.name}</span><b>{formatMoney(service.price)}</b></div> : <div className="select-prompt">Sélectionnez une prestation pour voir les créneaux disponibles.</div>}<div className="date-strip">{nextDays().map(day => <button type="button" className={date === day.date ? "date-active" : ""} key={day.date} onClick={() => { setDate(day.date); setTime(""); }}><small>{day.weekday}</small><b>{day.number}</b><small>{day.month}</small></button>)}</div><div className="time-grid">{availableTimes.map(timeOption => { const unavailable = isSlotUnavailable(date, timeOption, service?.duration ?? 45, intervals); return <button type="button" key={timeOption} disabled={unavailable} className={time === timeOption ? "time-active" : ""} onClick={() => { setTime(timeOption); setError(""); }}>{timeOption}</button>; })}</div><form className="booking-form" onSubmit={book}><label>Votre nom<input required placeholder="Prénom et nom" value={name} onChange={event => setName(event.target.value)}/></label><label>Votre téléphone<input required type="tel" placeholder="+221 77 000 00 00" value={phone} onChange={event => setPhone(event.target.value)}/></label>{error && <span className="form-message">{error}</span>}<button className="button button-primary button-wide" type="submit" disabled={!service || !time || bookingMutation.isPending}>{bookingMutation.isPending ? "Confirmation…" : "Confirmer mon rendez-vous"} <ArrowRight size={16}/></button><p className="privacy-note">Un ticket sécurisé sera créé immédiatement après confirmation.</p></form></aside>
    </div><div className="salon-mobile-note"><DemoNote/></div>
  </main><Footer/></div>;
}
