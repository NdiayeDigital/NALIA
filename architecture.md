# Architecture & design — NALIA

## Produit et périmètre technique

NALIA est un service SaaS web/PWA en français destiné aux salons de beauté proposant coiffure, maquillage ou les deux, ainsi qu’à leurs clients. Le projet repose sur le starter React, Express, tRPC et Drizzle/MySQL. Le prototype emploie un état local du navigateur pour démontrer les parcours sans écrire dans la base managée partagée. L’authentification, l’isolation multi-tenant, les quotas, les paiements et le stockage partagé des images devront être connectés à des services et procédures serveur avant usage réel.

## Offres et hypothèses de présentation

| Offre   | Prix affiché dans la maquette | Nouveaux clients/mois | Gestionnaires totaux affichés | Mise en avant accueil |
| ------- | ----------------------------: | --------------------: | ----------------------------: | --------------------- |
| Gratuit |                   0 FCFA/mois |                    10 |           2, principal inclus | Non                   |
| Mensuel |              10 000 FCFA/mois |                   100 |           5, principal inclus | Oui                   |
| Annuel  |                90 900 FCFA/an |                   100 |           5, principal inclus | Oui                   |

Le choix de l’offre annuelle comme prépaiement annuel avec les avantages du pack mensuel est retenu pour la maquette. À confirmer avant facturation : la périodicité mensuelle des 10 000 FCFA, le comptage du responsable principal dans le quota de gestionnaires et la mesure en nouveaux clients uniques par mois. Le prototype affiche ces hypothèses explicitement et n’encaisse aucun paiement.

## Design visuel

Direction retenue : **atelier éditorial crème et prune**, typographie chaleureuse et accents terracotta, cohérente avec un outil professionnel actuel et lisible.

- **Mouvement** : design éditorial contemporain inspiré des magazines indépendants de beauté et des ateliers artisanaux.
- **Principes** : hiérarchie typographique franche; parcours sans friction; chaleur sobre; lisibilité et usage au pouce.
- **Couleurs** : ivoire pour le calme, prune encre pour la structure, vert sauge pour les états confirmés, argile pour les actions.
- **Mise en page** : compositions asymétriques, dashboard aéré et catalogue photo visuel en cartes.
- **Motifs** : monogramme « n » stylisé issu du logo fourni, repères de planning et puces de statut.
- **Interaction** : tarifs et limites visibles avant le formulaire; choix explicite; avertissement sans paiement; états de réservation et d’approbation lisibles.
- **Animation** : transitions discrètes de 150–220 ms; respect de `prefers-reduced-motion`.
- **Typographie** : sérif système contrastée pour les titres, sans-serif système pour le corps; tailles fluides.
- **Essence** : « La gestion et la réservation des salons de beauté, sans rendez-vous perdu. » Accueillante, précise, actuelle.
- **Voix** : concise et rassurante. « Votre prochain rendez-vous commence ici. » « Un code, un créneau, c’est réservé. »
- **Mot-symbole** : logo utilisateur « nalia », monogramme prune et point terracotta; variantes intégrées pour l’interface et l’icône d’application.
- **Couleur signature** : prune encre, accent terracotta pour les actions.

Le PNG source fourni est conservé dans `assets/brand/nalia-logo-sheet-original.png`; le site sert `client/public/brand/nalia-wordmark.png` et `client/public/brand/nalia-app-icon.png`. `app.config.ts` référence un PNG relatif validé pour la marque plateforme. Le logo s’affiche dans l’en-tête, le pied de page, l’icône PWA et le favicon.

## Parcours et vues

Routes stables : `/` accueil, recherche par code et salons mis en avant; `/inscrire` comparaison des forfaits puis formulaire avec sélection coiffure/maquillage; `/salon` recherche par code; `/salon/:code` vitrine avec prestations filtrables par activité, portfolio beauté catégorisé et réservation; `/ticket/:id` ticket QR; `/gestion` espace salon et gestion du portfolio; `/admin` file d’approbation. Le prototype met à jour le navigateur courant; les opérations commerciales et multi-utilisateur restent simulées.

## Modèle de données cible

`Utilisateur 1—N Salon` en rôle principal. `Salon 1—N GestionnaireSalon`, `Prestation`, `CatégoriePortfolio`, `PhotoPortfolio`, `Employé`, `Disponibilité`, `Client` et `Réservation`. Une prestation porte la catégorie `coiffure` ou `maquillage`. `Réservation N—1 Client`, `Prestation` et `Employé`; `Réservation 1—1 Ticket`. La photo est stockée dans un service d’objets (clé et métadonnées en base), pas dans une colonne SQL. Les clients sont dédoublonnés par téléphone/email normalisé dans le tenant; les quotas de production sont vérifiés côté serveur. Le principal est inclus dans le nombre de places affiché par la maquette.

## Portfolio et médias

Le portfolio regroupe des exemples de coiffure et de maquillage sous des catégories libres, avec titre et photo. Le tableau de bord permet de créer une catégorie, de charger une photo, de choisir sa catégorie et de supprimer une image. Les fichiers téléversés sont redimensionnés/compressés dans le navigateur et enregistrés comme données locales pour la démo; le plafond d’images protège le quota du navigateur et ne représente pas une limite commerciale. La vitrine publique affiche les photos locales et filtre par catégorie. La migration des données de démonstration convertit les anciens champs `hairstyleCategories` et `hairstylePhotos` vers les nouveaux champs du portfolio sans supprimer le stockage `salonpro-demo-v1`. En production, téléverser les photos vers un stockage média partagé, conserver les clés/états de visibilité en base et ne servir que les photos publiées du salon actif.

## Référencement et partage

Le HTML de base fournit la langue française, un titre et une description cohérents, cinq mots-clés, ainsi que les métadonnées Open Graph et Twitter disponibles sans URL d’origine. Le composant SEO adapte ensuite le titre, la description et les robots à la route; les fiches de salons approuvés décrivent les activités réellement proposées. Billets QR, tableaux de bord, administration, erreurs et codes de salon inconnus reçoivent `noindex` côté client.

Aucun domaine public n’est connecté (`infra/domains` ne retourne aucun domaine). Les URL absolues `canonical`, `og:url` et `og:image` ne sont donc pas émises et ne seront ajoutées qu’après configuration d’une vraie origine publique; aucune URL de Preview n’est utilisée comme canonique. Les fichiers `robots.txt` et `sitemap.xml` restent générés par le gateway Webdev. Le prototype est une SPA dont les métadonnées par route ne sont mises à jour qu’après le chargement de React; le HTML initial fournit une description générique et un contenu de repli sans JavaScript. Pour une indexation fiable page par page, il faudra un pré-rendu ou SSR et des pages publiques alimentées par des données serveur avant le lancement.

## Images de démonstration et provenance

Trois images d’inspiration ont été collectées par recherche d’images, copiées dans l’espace du projet puis optimisées en WebP pour la maquette :

| Fichier servi                       | Image d’origine collectée                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `/gallery/demo/salon-braiding.webp` | https://files.manuscdn.com/search-media/310519663904454116/qjBo0s0odxOh8YIDgySMHs/Bi7WdjsVGttqQeRGyGTeCR.jpg |
| `/gallery/demo/long-braids.webp`    | https://files.manuscdn.com/search-media/310519663904454116/qjBo0s0odxOh8YIDgySMHs/LJ6d8QGfZA5DsnF36LGL6E.jpg |
| `/gallery/demo/braid-style.webp`    | https://files.manuscdn.com/search-media/310519663904454116/qjBo0s0odxOh8YIDgySMHs/F46SdbrxLPbrfxN55KzYAM.jpg |

Ces visuels sont uniquement des exemples de coiffures pour la démonstration; ils ne sont pas présentés comme des réalisations de Maison Nia ni d’un utilisateur réel. Aucun exemple photo de maquillage n’est fourni par défaut; un salon peut ajouter ses propres photos dans la catégorie correspondante.

## PWA et fonctionnement hors ligne

Manifeste propre, icône fournie et service worker léger; les API, réponses privées, tickets et données clients ne sont pas mis en cache. Les pages d’information peuvent s’ouvrir hors ligne si leurs ressources ont été consultées, mais réservations, pointages et paiement nécessitent le réseau. Le scan caméra n’est sollicité qu’à l’action de pointage, avec saisie manuelle de la référence en repli.

## Permissions et règles

L’administrateur plateforme approuve/refuse les inscriptions. Le gestionnaire principal contrôle les membres. Les rôles complémentaires sont `Planning`, `Accueil`, `Clientèle` et `Catalogue`; les permissions doivent être appliquées côté serveur. Les offres payantes sont mises en avant sur l’accueil dans le prototype si elles ont été approuvées. La limite de clients et de places gestionnaires est vérifiée côté serveur avant toute invitation ou création de nouveau client. Le portfolio est isolé par salon; le ticket QR ne transporte qu’une référence opaque et ne peut être pointé qu’une seule fois à la date de réservation par un gestionnaire autorisé.

## Benchmark et pistes de validation

Le benchmark public consulté montre des parcours locaux par lien, des réservations pour coiffure et maquillage, des rendez-vous à domicile et des options Wave/Orange Money. Les solutions de gestion mettent aussi en avant l’agenda par employé, les rappels, les dossiers clients, les commissions et le suivi des produits. Pour NALIA, les pistes d’acomptes, d’essais de maquillage, de réservations de groupe et de déplacement sont à valider auprès de salons pilotes avant de modifier les offres ou de connecter des paiements.
