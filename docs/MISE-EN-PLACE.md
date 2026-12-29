# Mise en place NALIA

## 1. Envoyer le projet dans Git

Depuis le dossier du projet :

```bash
git clone <URL_DU_DEPOT> nalia
cd nalia
pnpm install
cp .env.example .env
```

Ne jamais committer `.env`, une URL MySQL, une clé VAPID privée ou un token d’authentification.

```bash
git status
git add .
git commit -m "feat: brancher les réservations sur la base et ajouter les notifications push"
git push -u origin main
```

Si le dépôt contient déjà des fichiers, faire d’abord une branche dédiée :

```bash
git checkout -b feat/booking-persistence-push
```

## 2. Configurer la base

Renseigner `DATABASE_URL` dans l’environnement de développement et dans l’environnement de production. Puis appliquer le schéma :

```bash
pnpm db:push
```

Le schéma ajoute les tables `salons`, `salon_members`, `services`, `clients`, `bookings`, `push_subscriptions` et `notification_events`.

Pour initialiser un salon de test et ses prestations :

```bash
OWNER_OPEN_ID=<identifiant-authentifie> pnpm db:seed
```

Le seed est idempotent : il peut être relancé sans recréer le salon ni ses prestations.

## 3. Configurer les notifications push

Générer une paire VAPID :

```bash
pnpm exec web-push generate-vapid-keys
```

Copier les valeurs dans l’environnement :

```bash
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:notifications@votre-domaine.sn
```

La clé publique peut être exposée via l’API ; la clé privée doit rester uniquement côté serveur.

Le navigateur doit être servi en HTTPS en production. En local, `localhost` est généralement accepté par les navigateurs.

## 4. Fonctionnement actuel

Lorsqu’une réservation est créée :

1. le salon est vérifié comme approuvé ;
2. la prestation est vérifiée comme active et rattachée au salon ;
3. le client est dédoublonné par téléphone normalisé dans le salon ;
4. les chevauchements de créneau sont refusés côté serveur ;
5. une référence publique et un token de ticket opaque sont générés ;
6. le ticket est accessible avec `/ticket/<reference>?token=<token>` ;
7. une notification push est envoyée aux abonnements du salon et du client lorsque VAPID est configuré.

Le token brut n’est jamais enregistré en base : seul son hash est conservé.

## 5. Vérifications avant déploiement

```bash
pnpm check
pnpm test
pnpm build
```

Tester au minimum :

- deux réservations simultanées sur le même créneau ;
- un ticket avec token invalide ;
- une prestation appartenant à un autre salon ;
- un salon non approuvé ;
- un abonnement push expiré ;
- un utilisateur non autorisé qui tente de modifier une prestation.

## 6. État de la migration frontend

Le parcours public `recherche du salon → disponibilités → réservation → ticket` utilise désormais les routes serveur. Le dashboard contient le point d’activation des notifications et des routes sécurisées pour les données métier.

La migration complète des onglets du dashboard — réservations, clients, équipe, galerie et catalogue — doit continuer avant l’ouverture à plusieurs salons. Tant que cette migration n’est pas terminée, ne pas présenter les chiffres actuellement affichés comme des statistiques de production.

## 7. Protection des utilisateurs

Avant un pilote réel :

- ajouter une limitation de débit sur la création de réservation et l’abonnement push ;
- ajouter une politique de conservation et de suppression des données clients ;
- journaliser les décisions administrateur ;
- vérifier les permissions pour chaque mutation ;
- ajouter une confirmation d’annulation et de modification ;
- tester les parcours sur téléphone et connexion lente ;
- remplacer les données d’exemple et les textes « démo » restants.
