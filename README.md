# NALIA — Gestion & réservation pour salons de beauté

Application web/PWA en français destinée aux salons de beauté (coiffure, maquillage ou les deux) et à leurs client·es : recherche par code public, prise de rendez-vous, ticket QR sécurisé, notifications Web Push, espace de gestion salon et console d'administration.

## Stack technique

- **Frontend** : React 19, Vite 8, TypeScript, Tailwind CSS v4, Wouter, Radix UI, TanStack Query, tRPC, `qrcode`
- **Backend** : Express 4, tRPC 11 (`superjson`), Drizzle ORM, MySQL (`mysql2`), `zod`, `web-push` (VAPID)
- **Tests & Qualité** : Vitest, TypeScript (`tsc --noEmit`), Prettier, `esbuild`

## Installation locale

```bash
pnpm install
cp .env.example .env
```

Renseignez ensuite `DATABASE_URL` ainsi que les clés d'authentification et VAPID dans `.env`.

### Générer une paire de clés VAPID (notifications Web Push)

```bash
pnpm exec web-push generate-vapid-keys
```

Ne committez jamais `.env`, vos identifiants MySQL ni votre clé privée VAPID.

## Base de données

```bash
# Appliquer les migrations existantes
pnpm db:migrate

# Générer et appliquer une nouvelle migration après modification du schéma
pnpm db:push

# Initialiser un salon de démonstration (Maison Nia · NIA247)
OWNER_OPEN_ID=<identifiant-authentifie> pnpm db:seed
```

## Commandes principales

- `pnpm dev` : serveur de développement (respecte `PORT`, défaut `3000`)
- `pnpm check` : vérification TypeScript (`tsc --noEmit`)
- `pnpm test` : tests unitaires et serveur (Vitest)
- `pnpm build` : compilation client (`dist/public/`) et serveur (`dist/index.js`)
- `pnpm start` : démarrage en production
- `pnpm format` : formatage Prettier

## Documentation complémentaire

- [architecture.md](./architecture.md) — architecture cible, design et SEO
- [requirements.md](./requirements.md) — exigences produit et modèle logique
- [benchmark-beaute-senegal.md](./benchmark-beaute-senegal.md) — étude marché beauté au Sénégal
- [docs/MISE-EN-PLACE.md](./docs/MISE-EN-PLACE.md) — checklist déploiement et migration
