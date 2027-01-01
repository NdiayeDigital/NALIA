import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Star } from "lucide-react";

type ClientReview = {
  id: string;
  name: string;
  city: string;
  avatar: string;
  quote: string;
};

const AUTO_DELAY_MS = 4000;

const CLIENT_REVIEWS: ClientReview[] = [
  {
    id: "rev-1",
    name: "Aminata Diop",
    city: "Mermoz",
    avatar: "/avatars/client-1.jpg",
    quote: "QR scanné, créneau réservé en 30 secondes.",
  },
  {
    id: "rev-2",
    name: "Fatou Ndiaye",
    city: "Almadies",
    avatar: "/avatars/client-2.jpg",
    quote: "Les photos et durées réelles évitent toute surprise.",
  },
  {
    id: "rev-3",
    name: "Mariama Fall",
    city: "Sacré-Cœur",
    avatar: "/avatars/client-3.jpg",
    quote: "Simple, rapide et reçue exactement à l’heure.",
  },
  {
    id: "rev-4",
    name: "Khadija Sarr",
    city: "Plateau",
    avatar: "/avatars/client-4.jpg",
    quote: "Prix clairs en FCFA, sans compte obligatoire.",
  },
  {
    id: "rev-5",
    name: "Aïssatou Ba",
    city: "Liberté 6",
    avatar: "/avatars/client-5.jpg",
    quote: "Mon ticket reste lisible même hors ligne.",
  },
  {
    id: "rev-6",
    name: "Ndèye Gueye",
    city: "Point E",
    avatar: "/avatars/client-6.jpg",
    quote: "Partagé sur WhatsApp en un seul geste.",
  },
  {
    id: "rev-7",
    name: "Rokhaya Sy",
    city: "Ngor",
    avatar: "/avatars/client-7.jpg",
    quote: "Je retrouve mon salon grâce à son logo.",
  },
  {
    id: "rev-8",
    name: "Mame Diarra Sow",
    city: "Yoff",
    avatar: "/avatars/client-8.jpg",
    quote: "On arrive, on montre le QR, c’est tout.",
  },
  {
    id: "rev-9",
    name: "Seynabou Diallo",
    city: "Ouakam",
    avatar: "/avatars/client-9.jpg",
    quote: "Rendez-vous déplacé sans devoir téléphoner.",
  },
  {
    id: "rev-10",
    name: "Coumba Mbaye",
    city: "Thiès",
    avatar: "/avatars/client-10.jpg",
    quote: "Très fluide sur mon téléphone au quotidien.",
  },
];

function getVisibleCount(): number {
  if (typeof window === "undefined") return 3;
  if (window.innerWidth <= 640) return 1;
  if (window.innerWidth <= 1024) return 2;
  return 3;
}

export default function ClientReviewsCarousel() {
  const [visibleCount, setVisibleCount] = useState<number>(getVisibleCount);
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [animKey, setAnimKey] = useState(0);
  const touchStartX = useRef<number | null>(null);

  const maxIndex = Math.max(0, CLIENT_REVIEWS.length - visibleCount);

  useEffect(() => {
    const onResize = () => {
      const nextVisible = getVisibleCount();
      setVisibleCount(nextVisible);
      setActiveIndex(prev => Math.min(prev, Math.max(0, CLIENT_REVIEWS.length - nextVisible)));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const goTo = useCallback(
    (index: number) => {
      const wrapped = index > maxIndex ? 0 : index < 0 ? maxIndex : index;
      setActiveIndex(wrapped);
      setAnimKey(k => k + 1);
    },
    [maxIndex],
  );

  // Smooth auto-play paused on hover, touch, focus, or reduced-motion preference
  useEffect(() => {
    if (paused || typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setActiveIndex(prev => (prev >= maxIndex ? 0 : prev + 1));
      setAnimKey(k => k + 1);
    }, AUTO_DELAY_MS);
    return () => window.clearInterval(timer);
  }, [paused, maxIndex]);

  const handleTouchStart = (e: React.TouchEvent) => {
    setPaused(true);
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartX.current;
    const endX = e.changedTouches[0]?.clientX ?? null;
    touchStartX.current = null;
    if (startX !== null && endX !== null) {
      const delta = endX - startX;
      if (Math.abs(delta) > 42) {
        goTo(delta < 0 ? activeIndex + 1 : activeIndex - 1);
      }
    }
    setPaused(false);
  };

  const gapPx = 18;
  const pageCount = maxIndex + 1;
  const translateStyle = {
    transform: `translate3d(calc(-${activeIndex} * ((100% + ${gapPx}px) / ${visibleCount})), 0, 0)`,
  };

  return (
    <section
      className="reviews-section"
      aria-labelledby="reviews-title"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="reviews-header">
        <div>
          <span className="eyebrow">5,0 / 5 · 10 avis</span>
          <h2 id="reviews-title">Avis clients.</h2>
        </div>
        <div className="reviews-controls" aria-label="Changer d’avis">
          <button
            type="button"
            className="reviews-nav-btn"
            onClick={() => goTo(activeIndex - 1)}
            aria-label="Avis précédent"
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="reviews-nav-btn"
            onClick={() => goTo(activeIndex + 1)}
            aria-label="Avis suivant"
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        className="reviews-viewport"
        role="region"
        aria-roledescription="carrousel"
        aria-label="Avis de clientes NALIA"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="reviews-track" style={translateStyle}>
          {CLIENT_REVIEWS.map((review, idx) => {
            const isActive = idx >= activeIndex && idx < activeIndex + visibleCount;
            const isLead = idx === activeIndex;
            return (
              <article
                key={review.id}
                className={`review-card ${isActive ? "review-card-visible" : ""} ${isLead ? "review-card-lead" : ""}`}
                aria-hidden={!isActive}
              >
                <div className="review-stars" aria-label="5 étoiles sur 5">
                  {[0, 1, 2, 3, 4].map(starIdx => (
                    <Star key={starIdx} size={14} fill="currentColor" aria-hidden="true" />
                  ))}
                </div>

                <p className="review-quote">“{review.quote}”</p>

                <div className="review-author">
                  <img
                    src={review.avatar}
                    alt={review.name}
                    className="review-avatar"
                    loading="lazy"
                    decoding="async"
                    width={44}
                    height={44}
                  />
                  <div className="review-author-meta">
                    <strong>{review.name}</strong>
                    <span>{review.city}</span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <div className="reviews-dots" role="tablist" aria-label="Pagination des avis">
        {Array.from({ length: pageCount }).map((_, idx) => {
          const selected = activeIndex === idx;
          return (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={`Avis ${idx + 1}`}
              className={selected ? "reviews-dot reviews-dot-active" : "reviews-dot"}
              onClick={() => goTo(idx)}
            >
              {selected && !paused && <span key={animKey} className="reviews-dot-fill" />}
            </button>
          );
        })}
      </div>
    </section>
  );
}
