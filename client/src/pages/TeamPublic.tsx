import { useMemo } from "react";
import { Link } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  KeyRound,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { useDemo, WEEKDAY_LABELS, type ManagerRole } from "@/lib/demoStore";

const ROLE_GUIDE: { role: ManagerRole; summary: string }[] = [
  {
    role: "Principale",
    summary: "Accès complet au salon, aux offres, à la galerie, aux statistiques et à la gestion des codes PIN.",
  },
  {
    role: "Planning",
    summary: "Interface dédiée au planning personnel, aux jours travaillés et aux créneaux disponibles.",
  },
  {
    role: "Accueil",
    summary: "Arrivées du jour, scan des tickets QR et pointage des clientes sans accès aux réglages sensibles.",
  },
  {
    role: "Clientèle",
    summary: "Carnet clients, historique des visites et suivi des rendez-vous réguliers.",
  },
  {
    role: "Catalogue",
    summary: "Mise à jour des prestations, des tarifs, de la galerie coiffure/maquillage et des durées.",
  },
];

export default function TeamPublic() {
  const { data } = useDemo();

  // Strictly expose public display fields only — never email, phone, or pinHash
  const publicMembers = useMemo(() => {
    const approved = data.salons.filter(s => s.status === "approved");
    return approved.flatMap(salon =>
      data.managers
        .filter(m => m.salonCode === salon.code)
        .map(m => ({
          id: `${salon.code}-${m.id}`,
          name: m.name,
          role: m.role,
          salonCode: salon.code,
          salonName: salon.name,
          salonCity: salon.city,
          availableDays: m.availableDays,
        })),
    );
  }, [data.managers, data.salons]);

  return (
    <div className="page-frame">
      <Header active="team" />
      <main className="public-discovery-page">
        <div className="public-topline">
          <Link href="/" className="back-link">
            <ArrowLeft size={15} /> Retour à l’accueil
          </Link>
          <Link href="/gestion?tab=team" className="button button-secondary button-small">
            <KeyRound size={14} /> Configurer mon équipe · Espace Pro
          </Link>
        </div>

        <section className="public-team-hero">
          <div className="public-team-hero-copy">
            <span className="eyebrow">Équipe &amp; organisation</span>
            <h1>
              Chaque talent.
              <br />
              <em>Son espace protégé.</em>
            </h1>
            <p>
              Découvrez les professionnels des salons inscrits et le fonctionnement des 5 rôles
              NALIA. Aucune donnée privée (e-mail, téléphone ou code PIN) n’est exposée ici.
            </p>
            <div className="public-hero-actions">
              <Link href="/salon" className="button button-primary">
                Réserver avec un salon <ArrowRight size={15} />
              </Link>
              <Link href="/galerie" className="button button-secondary">
                Voir la galerie
              </Link>
            </div>
          </div>
          <div className="public-team-hero-media">
            <img
              src="/editorial/editorial-team.jpg"
              alt="Professionnelle en salon de coiffure"
              referrerPolicy="no-referrer"
            />
          </div>
        </section>

        {publicMembers.length > 0 && (
          <section className="public-section-block" aria-labelledby="public-team-members-title">
            <div className="featured-heading">
              <div>
                <span className="eyebrow">Professionnels publiés</span>
                <h2 id="public-team-members-title">Équipes des salons validés.</h2>
              </div>
              <span className="public-count-note">
                <Users size={14} /> {publicMembers.length} membre{publicMembers.length > 1 ? "s" : ""}
              </span>
            </div>
            <div className="public-team-grid">
              {publicMembers.map(member => (
                <article className="public-team-card" key={member.id}>
                  <div className="public-team-card-top">
                    <span className="home-member-avatar">
                      {(member.name.trim()[0] || "N").toUpperCase()}
                    </span>
                    <div>
                      <h3>{member.name}</h3>
                      <span className="public-role-tag">{member.role}</span>
                    </div>
                  </div>
                  <p className="public-salon-line">
                    <Store size={13} /> {member.salonName} · {member.salonCity}
                  </p>
                  <p className="public-days-line">
                    <CalendarDays size={13} />{" "}
                    {member.availableDays
                      .map(day => WEEKDAY_LABELS[day])
                      .filter(Boolean)
                      .join(" · ") || "Horaires sur la fiche du salon"}
                  </p>
                  <Link
                    href={`/salon/${encodeURIComponent(member.salonCode)}`}
                    className="button button-secondary button-small button-wide"
                  >
                    Prendre rendez-vous <ArrowRight size={13} />
                  </Link>
                </article>
              ))}
            </div>
          </section>
        )}

        <section className="public-roles-band" aria-labelledby="roles-guide-title">
          <div className="featured-heading">
            <div>
              <span className="eyebrow">Organisation par rôle</span>
              <h2 id="roles-guide-title">5 espaces dédiés pour votre équipe.</h2>
            </div>
            <span className="public-count-note">
              <ShieldCheck size={14} /> Droits d’accès par rôle
            </span>
          </div>
          <div className="public-roles-grid">
            {ROLE_GUIDE.map(item => (
              <article className="public-role-card" key={item.role}>
                <span className="public-role-tag">{item.role}</span>
                <p>{item.summary}</p>
              </article>
            ))}
          </div>
          <div className="public-roles-cta">
            <p>
              Vous êtes gérante d’un salon ? Configurez votre équipe dès l’inscription avec 1 mois gratuit offert
              (jusqu’à 2 gérantes, 5 sur le pack Mensuel et 10 sur l’Annuel).
            </p>
            <div className="public-hero-actions">
              <Link href="/inscrire" className="button button-primary">
                Voir les offres salons <ArrowRight size={15} />
              </Link>
              <Link href="/gestion?tab=team" className="button button-secondary">
                Accéder à mon équipe
              </Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
