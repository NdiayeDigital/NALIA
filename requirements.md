# Exigences produit — NALIA

## Objectif

NALIA est une plateforme SaaS web/PWA en français pour les salons de beauté proposant coiffure, maquillage ou les deux. Elle permet l’inscription et la gestion d’un salon, la découverte par code, la réservation, la présentation d’un portfolio et le pointage des rendez-vous par QR.

## Modèle économique affiché avant inscription salon

| Offre   | Prix de la maquette |                     Limite client affichée |                          Gestionnaires affichés | Mise en avant accueil |
| ------- | ------------------: | -----------------------------------------: | ----------------------------------------------: | --------------------- |
| Gratuit |         0 FCFA/mois |       10 nouveaux clients uniques par mois | 2 places au total, responsable principal inclus | Non                   |
| Mensuel |    10 000 FCFA/mois |      100 nouveaux clients uniques par mois | 5 places au total, responsable principal inclus | Oui                   |
| Annuel  |      90 900 FCFA/an | Même capacité affichée que le pack mensuel | 5 places au total, responsable principal inclus | Oui                   |

L’offre annuelle reprend, pour cette maquette, les limites et avantages de l’offre mensuelle, conformément à l’interprétation retenue après échange. La périodicité mensuelle du pack à 10 000 FCFA, le fait d’inclure le responsable principal dans le nombre de gestionnaires et la définition du quota comme nouveaux clients uniques créés pendant le mois sont des hypothèses de présentation à confirmer avant toute facturation. La maquette les signale comme telles. Les réservations répétées d’un client ne créent pas de client unique supplémentaire. Aucun paiement n’est demandé dans le prototype.

## Parcours client

- L’accueil distingue le parcours client et le parcours salon.
- Un client trouve un salon par son code public et consulte ses prestations, qui sont classées en coiffure ou maquillage.
- Le client peut filtrer ces prestations par activité, choisir un créneau, puis saisir ses coordonnées.
- La vitrine présente les exemples de coiffure et de maquillage dans un portfolio classé par catégories.
- Le ticket confirmé contient un QR opaque, la date, l’heure, le service et la référence. Le salon vérifie le ticket à la date du rendez-vous et marque la présence.

## Parcours salon et plateforme

- Le bouton d’inscription ouvre d’abord la comparaison des offres, tarifs et limites, avant le formulaire.
- Le responsable choisit une offre et indique si son salon propose la coiffure, le maquillage ou les deux. Il soumet ensuite les informations du salon; la demande reste en attente de validation par l’administrateur.
- Un salon validé possède un code/lien public, des prestations avec catégorie, une galerie beauté par catégories, ses clients, ses rendez-vous et son équipe.
- Les salons sur une offre avec mise en avant figurent dans la section dédiée de l’accueil (vitrine simulée dans le prototype).
- Le gestionnaire principal contrôle les accès et attribue des rôles distincts. Les rôles existants sont Planning, Accueil, Clientèle et Catalogue.
- Le salon peut ajouter des photos de coiffures ou de maquillage, choisir leur catégorie, les légender et les retirer. La maquette ne fixe pas de limite commerciale de photos ou de catégories.

## Identité et référencement

- Le nom officiel de la plateforme est NALIA. Employer le mot-symbole fourni dans l’interface partagée, le billet, le favicon et l’icône installable/PWA.
- Les pages publiques reçoivent des titres, descriptions et métadonnées de partage en français, adaptés à leur route et à l’activité réelle du salon; les billets, vues de gestion et erreurs sont marqués `noindex`.
- Ne pas inventer de domaine : les balises canoniques et URL absolues de partage attendent la configuration d’une origine publique officielle. La génération de `robots.txt` et `sitemap.xml` reste celle du gateway Webdev.
- Le prototype est une SPA fondée sur `localStorage`; ses métadonnées de route sont ajustées après le chargement de React. Un pré-rendu/SSR des pages publiques reste nécessaire pour garantir un SEO crawler-grade sur le HTML initial.

## PWA et appareils

- Expérience responsive installable avec manifeste, icône et cache sélectif de l’interface. Les opérations serveur et réservations restent connectées.
- Interface adaptée au téléphone; caméra pour le QR si disponible, avec saisie de référence en repli.

## Modèle logique cible

| Entité                   | Champs clés / rôle                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| Utilisateur              | `id`, identité d’authentification, dates                                                              |
| Salon                    | `id`, `principalUserId`, nom, code unique, adresse/téléphone, statut, offre et période de facturation |
| GestionnaireSalon        | `salonId`, `userId`, rôle, actif; places actives plafonnées par l’offre                               |
| Prestation               | `salonId`, nom, description, catégorie (`coiffure` ou `maquillage`), durée, prix, active              |
| CatégoriePortfolio       | `salonId`, nom, ordre                                                                                 |
| PhotoPortfolio           | `salonId`, `categoryId`, titre, `imageObjectKey`, statut/visibilité, date de création                 |
| Employé / Disponibilité  | Salon, profil et horaires ouvrés                                                                      |
| Client                   | `salonId`, nom, téléphone/email normalisés, `createdAt`; dédoublonné par salon                        |
| Réservation              | Salon, client, service, employé, début/fin, prix réservé, statut                                      |
| Ticket                   | Réservation, jeton opaque, heure et auteur du pointage                                                |
| JournalValidationSalon   | Salon, administrateur, décision, note, date                                                           |
| Abonnement / Facturation | Salon, offre, état, dates de période, référence d’événement de paiement                               |

## Relations et règles métier visées

Un utilisateur peut gérer plusieurs salons; chaque salon possède ses services, employés, catégories de portfolio, photos, clients, gestionnaires, réservations et validations. Les données média stockent des clés d’objets selon l’usage, pas des fichiers en base. Toute lecture/écriture privée vérifie côté serveur le salon et les permissions. La recherche publique par code ne retourne que la vitrine d’un salon approuvé, ses catégories/photos publiées et ses services visibles.

En production, les limites de gestionnaires et de clients doivent être vérifiées côté serveur; elles ne peuvent pas reposer uniquement sur l’interface. Quand le quota client est atteint, les fiches existantes restent accessibles et aucune donnée n’est supprimée. Une réservation ne peut être créée que pour un salon approuvé, un service actif et une plage disponible. Un QR ne contient aucune donnée personnelle; le pointage vérifie salon, statut, date, jeton unique et absence de pointage antérieur.

## Pistes produit issues du benchmark

Les outils et fiches locaux consultés mettent en avant la réservation par lien mobile, les rappels, les paiements mobiles et les services à domicile. Pour NALIA, les pistes à étudier avec des salons pilotes sont les acomptes pour les prestations longues ou événementielles, les essais de maquillage, les réservations de groupe et les frais de déplacement. Ces pistes ne sont ni des fonctions déjà livrées ni des règles tarifaires validées.

## Portée du prototype

Le prototype démontre le choix d’offre avant inscription, la sélection des activités coiffure/maquillage, les prestations filtrables, les réservations avec ticket QR, la vitrine par code et l’ajout local de photos/catégories dans un portfolio beauté. Aucun paiement, compte utilisateur, authentification, validation protégée, stockage média partagé, isolation multi-tenant réelle ni contrôle serveur des quotas n’est fourni. Les réservations, prix et images préchargés sont des données de démonstration, pas des tarifs ou réalisations vérifiés. La mise en production nécessite une authentification, les règles et schémas serveur, un stockage d’images partagé, un prestataire de paiement et la confirmation des règles commerciales.
