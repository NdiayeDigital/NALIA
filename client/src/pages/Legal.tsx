import { Link, useLocation } from "wouter";
import { ArrowLeft, Cookie, FileText, Lock, Mail, Scale } from "lucide-react";
import { Footer, Header } from "@/components/Site";

type LegalSection = "mentions" | "confidentialite" | "cgu" | "cookies";

const navItems: { id: LegalSection; href: string; label: string; icon: typeof FileText }[] = [
  { id: "mentions", href: "/mentions-legales", label: "Mentions légales", icon: Scale },
  { id: "confidentialite", href: "/confidentialite", label: "Confidentialité", icon: Lock },
  { id: "cgu", href: "/cgu", label: "CGU", icon: FileText },
  { id: "cookies", href: "/cookies", label: "Cookies", icon: Cookie },
];

export default function LegalPage() {
  const [location] = useLocation();
  const path = location.split("?")[0];
  const active: LegalSection =
    path === "/confidentialite"
      ? "confidentialite"
      : path === "/cgu"
        ? "cgu"
        : path === "/cookies"
          ? "cookies"
          : "mentions";

  return (
    <div className="page-frame">
      <Header />
      <main className="legal-page">
        <Link href="/" className="back-link"><ArrowLeft size={15} /> Retour à l’accueil</Link>

        <div className="legal-heading">
          <span className="eyebrow">Informations légales · NALIA 2027</span>
          <h1>
            {active === "mentions" && "Mentions légales"}
            {active === "confidentialite" && "Politique de confidentialité"}
            {active === "cgu" && "Conditions générales d’utilisation"}
            {active === "cookies" && "Politique relative aux cookies"}
          </h1>
          <p>Dernière mise à jour : janvier 2027.</p>
        </div>

        <nav className="legal-tabs" aria-label="Documents légaux">
          {navItems.map(item => {
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                href={item.href}
                className={active === item.id ? "legal-tab-active" : ""}
              >
                <Icon size={15} /> {item.label}
              </Link>
            );
          })}
        </nav>

        <article className="legal-content">
          {active === "mentions" && (
            <>
              <section id="editeur">
                <h2>1. Éditeur de la plateforme</h2>
                <p>
                  La plateforme <strong>NALIA</strong> est un service numérique de prise de rendez-vous
                  et de gestion pour les salons de coiffure, de soins et de maquillage.
                </p>
                <ul>
                  <li><strong>Nom commercial :</strong> NALIA</li>
                  <li><strong>Contact :</strong> <a href="mailto:contact@nalia.app">contact@nalia.app</a></li>
                  <li><strong>Siège d’exploitation :</strong> Dakar, Sénégal</li>
                </ul>
              </section>
              <section>
                <h2>2. Hébergement & infrastructure</h2>
                <p>
                  L’interface web et les fonctions serveur sont hébergées sur <strong>Vercel Inc.</strong>
                  (440 N Barranca Ave #4133, Covina, CA 91723, États-Unis). La base de données et
                  l’authentification par code OTP (e-mail / SMS) reposent sur <strong>Supabase</strong>.
                </p>
              </section>
              <section>
                <h2>3. Propriété intellectuelle</h2>
                <p>
                  L’ensemble des éléments graphiques, logos, textes, interfaces, codes sources et marques
                  NALIA sont protégés par le droit de la propriété intellectuelle. Toute reproduction ou
                  exploitation non autorisée est interdite.
                </p>
              </section>
              <section id="contact">
                <h2>4. Signaler un contenu ou nous contacter</h2>
                <p>
                  Pour toute question légale, commerciale ou relative à la protection de vos données :{" "}
                  <a href="mailto:contact@nalia.app"><Mail size={13} /> contact@nalia.app</a>.
                </p>
              </section>
            </>
          )}

          {active === "confidentialite" && (
            <>
              <section>
                <h2>1. Données collectées</h2>
                <p>
                  Dans le cadre de l’inscription obligatoire par code OTP et de la prise de rendez-vous,
                  NALIA collecte uniquement les données strictement nécessaires :
                </p>
                <ul>
                  <li><strong>Utilisateurs & clients :</strong> nom, numéro de téléphone et/ou adresse e-mail vérifiés par OTP, historique des réservations et tickets QR.</li>
                  <li><strong>Salons & gérants :</strong> nom de l’établissement, adresse, ville, téléphone, prestations, photos de portfolio, créneaux horaires et e-mails/téléphones des membres de l’équipe.</li>
                </ul>
              </section>
              <section>
                <h2>2. Finalités & base légale</h2>
                <p>
                  Vos données servent à sécuriser votre accès via code à usage unique (OTP), confirmer vos
                  rendez-vous, permettre aux salons d’organiser leur planning et vous transmettre des
                  notifications ou rappels liés à vos réservations. Conformément à la loi sénégalaise
                  n° 2008-12 sur la protection des données à caractère personnel, nous appliquons les
                  principes de minimisation et de sécurité renforcée.
                </p>
              </section>
              <section>
                <h2>3. Sécurité & authentification</h2>
                <p>
                  Les échanges sont chiffrés via HTTPS (TLS). Les codes OTP sont générés de façon
                  cryptographique, conservés sous forme hachée, limités dans le temps (10 minutes) et
                  protégés contre les tentatives abusives. Les jetons de session sont vérifiés côté serveur.
                </p>
              </section>
              <section>
                <h2>4. Conservation & droits</h2>
                <p>
                  Vos données sont conservées tant que votre compte est actif, puis supprimées ou
                  anonymisées selon les obligations légales. Vous disposez d’un droit d’accès, de
                  rectification, d’opposition et de suppression en écrivant à{" "}
                  <a href="mailto:contact@nalia.app">contact@nalia.app</a>.
                </p>
              </section>
            </>
          )}

          {active === "cgu" && (
            <>
              <section>
                <h2>1. Objet du service</h2>
                <p>
                  NALIA met en relation les clientes et clients avec des salons de coiffure et de beauté
                  professionnels, et fournit aux établissements des outils de gestion de planning,
                  d’équipe, de galerie et de tickets QR.
                </p>
              </section>
              <section>
                <h2>2. Inscription obligatoire par OTP</h2>
                <p>
                  L’accès à la réservation, à l’inscription d’un salon et à la gestion de compte requiert
                  une vérification préalable par code OTP envoyé par e-mail ou numéro de téléphone. Chaque
                  utilisateur est responsable de la confidentialité de ses codes et de l’exactitude de
                  ses coordonnées.
                </p>
              </section>
              <section>
                <h2>3. Offres & tarifs professionnels</h2>
                <ul>
                  <li><strong>Gratuit (0 FCFA/mois) :</strong> jusqu’à 10 nouveaux clients/mois et 2 gérants.</li>
                  <li><strong>Mensuel (4 900 FCFA/mois) :</strong> jusqu’à 100 nouveaux clients/mois et 5 gérants.</li>
                  <li><strong>Annuel (39 900 FCFA/an) :</strong> clients illimités et jusqu’à 10 gérants avec créneaux individuels.</li>
                </ul>
                <p>
                  La publication publique d’un salon sur la plateforme est soumise à validation par l’équipe
                  NALIA. Les prestations réservées sont réglées directement auprès du salon.
                </p>
              </section>
              <section>
                <h2>4. Engagements & responsabilité</h2>
                <p>
                  Les salons sont seuls responsables de leurs tarifs, disponibilités, photos publiées et de
                  la qualité de leurs prestations. NALIA s’efforce d’assurer la disponibilité continue du
                  service et peut suspendre tout compte ne respectant pas les présentes conditions.
                </p>
              </section>
            </>
          )}

          {active === "cookies" && (
            <>
              <section>
                <h2>1. Stockage strictement nécessaire</h2>
                <p>
                  NALIA n’utilise aucun cookie publicitaire ni traceur marketing tiers. Seuls des éléments
                  techniques indispensables au bon fonctionnement sont employés :
                </p>
                <ul>
                  <li><strong>Ticket hors connexion :</strong> sauvegarde locale du dernier ticket QR sur votre téléphone afin d’y accéder sans réseau.</li>
                  <li><strong>Préférences d’interface :</strong> mémorisation de vos réglages de notifications locales.</li>
                  <li><strong>Cache PWA :</strong> amélioration de la rapidité d’ouverture sur mobile.</li>
                </ul>
              </section>
              <section>
                <h2>2. Gestion & suppression</h2>
                <p>
                  Vous pouvez effacer à tout moment les données locales depuis les réglages de votre
                  navigateur. La désactivation du stockage local peut limiter l’accès hors connexion à
                  votre ticket QR.
                </p>
              </section>
            </>
          )}
        </article>
      </main>
      <Footer />
    </div>
  );
}
