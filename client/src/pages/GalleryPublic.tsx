import { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Clock3,
  Images,
  Scissors,
  Search,
  Sparkles,
  Store,
} from "lucide-react";
import { Footer, Header } from "@/components/Site";
import {
  formatDuration,
  formatMoney,
  useDemo,
  type ServiceCategory,
} from "@/lib/demoStore";

type FilterKind = "all" | ServiceCategory;

type EditorialLook = {
  id: string;
  title: string;
  category: string;
  serviceType: ServiceCategory;
  durationLabel: string;
  imageUrl: string;
  note: string;
};

const EDITORIAL_LOOKS: EditorialLook[] = [
  {
    id: "editorial-braids",
    title: "Tresses knotless & finitions soignées",
    category: "Tresses",
    serviceType: "coiffure",
    durationLabel: "Durée liée à la prestation",
    imageUrl: "/editorial/editorial-braids.jpg",
    note: "Inspiration éditoriale — les salons ajoutent leurs propres réalisations dès l’inscription.",
  },
  {
    id: "editorial-makeup",
    title: "Maquillage lumineux naturel",
    category: "Maquillage",
    serviceType: "maquillage",
    durationLabel: "Durée libre paramétrable",
    imageUrl: "/editorial/editorial-makeup.jpg",
    note: "Inspiration éditoriale — chaque photo précise le type de prestation et le temps estimé.",
  },
  {
    id: "editorial-salon",
    title: "Soins, brushing & coupe sur-mesure",
    category: "Coiffage",
    serviceType: "coiffure",
    durationLabel: "Créneau calculé automatiquement",
    imageUrl: "/editorial/hero-salon.jpg",
    note: "Inspiration éditoriale — choisissez un salon pour consulter ses créneaux réels.",
  },
];

export default function GalleryPublic() {
  const { data } = useDemo();
  const [filter, setFilter] = useState<FilterKind>("all");
  const [query, setQuery] = useState("");

  const publishedPhotos = useMemo(() => {
    const approved = data.salons.filter(s => s.status === "approved");
    return approved.flatMap(salon =>
      salon.portfolioPhotos.map(photo => {
        const linked = photo.linkedServiceId
          ? salon.services.find(sv => sv.id === photo.linkedServiceId)
          : undefined;
        return {
          id: `${salon.code}-${photo.id}`,
          title: photo.title,
          category: photo.category,
          serviceType: photo.serviceType,
          durationMinutes: linked?.duration ?? photo.durationMinutes,
          price: linked?.price,
          linkedName: linked?.name,
          imageUrl: photo.imageUrl,
          salonCode: salon.code,
          salonName: salon.name,
          salonCity: salon.city,
        };
      }),
    );
  }, [data.salons]);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredPhotos = useMemo(() => {
    return publishedPhotos.filter(item => {
      if (filter !== "all" && item.serviceType !== filter) return false;
      if (!normalizedQuery) return true;
      return (
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.category.toLowerCase().includes(normalizedQuery) ||
        item.salonName.toLowerCase().includes(normalizedQuery) ||
        item.salonCity.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [filter, normalizedQuery, publishedPhotos]);

  const filteredEditorial = useMemo(() => {
    return EDITORIAL_LOOKS.filter(item => {
      if (filter !== "all" && item.serviceType !== filter) return false;
      if (!normalizedQuery) return true;
      return (
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.category.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [filter, normalizedQuery]);

  const hasLivePhotos = publishedPhotos.length > 0;

  return (
    <div className="page-frame">
      <Header active="gallery" />
      <main className="public-discovery-page">
        <div className="public-topline">
          <Link href="/" className="back-link">
            <ArrowLeft size={15} /> Retour à l’accueil
          </Link>
          <Link href="/gestion?tab=gallery" className="button button-secondary button-small">
            <Store size={14} /> Gérer ma galerie · Espace Pro
          </Link>
        </div>

        <section className="public-discovery-hero">
          <div>
            <span className="eyebrow">Galerie beauté publique</span>
            <h1>
              Coiffures &amp; maquillage.
              <br />
              <em>Avec durée réelle.</em>
            </h1>
            <p>
              Explorez librement les réalisations publiées par les salons validés. Aucun compte
              n’est requis pour parcourir la galerie et choisir votre prochain style.
            </p>
          </div>
          <div className="public-hero-actions">
            <Link href="/salon" className="button button-primary">
              Trouver un salon <ArrowRight size={15} />
            </Link>
            <Link href="/equipe" className="button button-secondary">
              Voir l’équipe
            </Link>
          </div>
        </section>

        <section className="public-filter-bar" aria-label="Filtrer la galerie">
          <div className="public-filter-tabs" role="tablist">
            {(
              [
                { id: "all", label: "Tout" },
                { id: "coiffure", label: "Coiffure" },
                { id: "maquillage", label: "Maquillage" },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                className={filter === tab.id ? "public-tab-active" : ""}
                onClick={() => setFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <label className="public-search-box">
            <Search size={16} />
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Tresses, maquillage, salon ou ville…"
              aria-label="Rechercher dans la galerie"
            />
          </label>
        </section>

        {hasLivePhotos ? (
          filteredPhotos.length > 0 ? (
            <section className="public-gallery-grid" aria-label="Réalisations des salons">
              {filteredPhotos.map(photo => (
                <article className="public-gallery-card" key={photo.id}>
                  <div className="public-gallery-media">
                    <img
                      src={photo.imageUrl}
                      alt={photo.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <span className="public-media-duration">
                      <Clock3 size={12} /> {formatDuration(photo.durationMinutes)}
                    </span>
                  </div>
                  <div className="public-gallery-body">
                    <div className="public-card-meta">
                      <span>{photo.serviceType === "maquillage" ? "Maquillage" : "Coiffure"}</span>
                      <span>{photo.category}</span>
                    </div>
                    <h2>{photo.title}</h2>
                    <p className="public-salon-line">
                      <Store size={13} /> {photo.salonName} · {photo.salonCity}
                    </p>
                    <div className="public-gallery-foot">
                      <div>
                        {typeof photo.price === "number" ? (
                          <b>{formatMoney(photo.price)}</b>
                        ) : (
                          <small>{photo.linkedName ? photo.linkedName : "Tarif selon salon"}</small>
                        )}
                      </div>
                      <Link
                        href={`/salon/${encodeURIComponent(photo.salonCode)}`}
                        className="button button-primary button-small"
                      >
                        Réserver <ArrowRight size={13} />
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </section>
          ) : (
            <section className="public-empty-state">
              <Images size={24} />
              <h2>Aucune réalisation ne correspond à cette recherche</h2>
              <p>Essayez un autre mot-clé ou réinitialisez les filtres.</p>
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
              >
                Afficher toute la galerie
              </button>
            </section>
          )
        ) : (
          <section className="public-editorial-section" aria-label="Inspiration éditoriale">
            <div className="public-editorial-banner">
              <Sparkles size={16} />
              <span>
                <b>Inspiration éditoriale</b> — Aucune photo de salon validé n’est encore publiée
                sur cet appareil. Les salons ajoutent leurs propres réalisations, tarifs et durées
                depuis leur espace professionnel.
              </span>
            </div>
            <div className="public-gallery-grid">
              {filteredEditorial.map(item => (
                <article className="public-gallery-card" key={item.id}>
                  <div className="public-gallery-media">
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <span className="public-media-duration">
                      <Scissors size={12} /> Inspiration éditoriale
                    </span>
                  </div>
                  <div className="public-gallery-body">
                    <div className="public-card-meta">
                      <span>{item.serviceType === "maquillage" ? "Maquillage" : "Coiffure"}</span>
                      <span>{item.category}</span>
                    </div>
                    <h2>{item.title}</h2>
                    <p className="public-salon-line">
                      <Clock3 size={13} /> {item.durationLabel}
                    </p>
                    <small className="public-editorial-note">{item.note}</small>
                    <div className="public-gallery-foot">
                      <Link href="/salon" className="text-link">
                        Chercher un salon <ArrowRight size={13} />
                      </Link>
                      <Link href="/inscrire" className="button button-primary button-small">
                        Publier mes photos
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
