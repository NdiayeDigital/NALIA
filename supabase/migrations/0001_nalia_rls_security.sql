-- NALIA — Schéma initial & politiques de sécurité Row Level Security (RLS) pour Supabase
-- À exécuter dans : Supabase Dashboard -> SQL Editor -> New query
-- Important : toutes les tables ont RLS activé par défaut (moindre privilège).

create extension if not exists pgcrypto;

-- 1) Profils utilisateurs (liés à auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  phone text,
  city text,
  preferred_style text,
  notes text,
  -- Les droits administrateur ne sont JAMAIS attribués côté client.
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) Salons
create table if not exists public.salons (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  public_code text not null unique,
  name text not null,
  city text not null,
  address text not null default '',
  phone text not null default '',
  description text not null default '',
  plan text not null default 'free' check (plan in ('free', 'monthly', 'annual')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists salons_public_code_idx on public.salons (public_code);
create index if not exists salons_owner_id_idx on public.salons (owner_id);
create index if not exists salons_status_idx on public.salons (status);

-- 3) Prestations (coiffure / maquillage)
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons (id) on delete cascade,
  name text not null,
  description text not null default '',
  category text not null default 'coiffure' check (category in ('coiffure', 'maquillage')),
  duration_minutes integer not null check (duration_minutes between 15 and 600),
  price_xof integer not null check (price_xof >= 0),
  photo_url text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists services_salon_id_idx on public.services (salon_id);

-- 4) Galerie beauté (durée liée ou libre)
create table if not exists public.portfolio_photos (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons (id) on delete cascade,
  linked_service_id uuid references public.services (id) on delete set null,
  title text not null,
  category text not null default 'Tresses',
  service_type text not null default 'coiffure' check (service_type in ('coiffure', 'maquillage')),
  image_url text not null,
  duration_minutes integer not null check (duration_minutes between 15 and 600),
  created_at timestamptz not null default now()
);

create index if not exists portfolio_photos_salon_id_idx on public.portfolio_photos (salon_id);

-- 5) Équipe & rôles (e-mail, téléphone et pin_hash protégés côté serveur/propriétaire)
create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons (id) on delete cascade,
  name text not null,
  role text not null check (role in ('Principale', 'Planning', 'Accueil', 'Clientèle', 'Catalogue')),
  email text not null default '',
  phone text not null default '',
  pin_hash text,
  available_days integer[] not null default '{1,2,3,4,5,6}',
  available_slots text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists team_members_salon_id_idx on public.team_members (salon_id);

-- Vue publique stricte : aucune donnée privée (ni e-mail, ni téléphone, ni pin_hash)
create or replace view public.team_members_public
with (security_invoker = false) as
select
  tm.id,
  tm.salon_id,
  tm.name,
  tm.role,
  tm.available_days
from public.team_members tm
join public.salons s on s.id = tm.salon_id
where s.status = 'approved';

-- 6) Réservations & tickets QR
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons (id) on delete cascade,
  service_id uuid references public.services (id) on delete set null,
  client_id uuid references auth.users (id) on delete set null,
  ticket_reference text not null unique,
  ticket_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  service_name text not null,
  stylist text not null default '',
  duration_minutes integer not null check (duration_minutes between 15 and 600),
  price_xof integer not null check (price_xof >= 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  client_name text not null,
  client_phone text not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'checked_in', 'cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists bookings_salon_id_idx on public.bookings (salon_id);
create index if not exists bookings_client_id_idx on public.bookings (client_id);

-- 7) Activation obligatoire de Row Level Security (RLS) sur toutes les tables
alter table public.profiles enable row level security;
alter table public.salons enable row level security;
alter table public.services enable row level security;
alter table public.portfolio_photos enable row level security;
alter table public.team_members enable row level security;
alter table public.bookings enable row level security;

-- Helper : vérifie si l'utilisateur authentifié est propriétaire d'un salon
create or replace function public.is_salon_owner(target_salon_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.salons s
    where s.id = target_salon_id
      and s.owner_id = auth.uid()
  );
$$;

-- Politiques PROFILES : accès strictement limité à son propre profil
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id and is_admin = false);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id and is_admin = false);

-- Politiques SALONS : lecture publique uniquement si 'approved', écriture par propriétaire
drop policy if exists "salons_public_read_approved" on public.salons;
create policy "salons_public_read_approved" on public.salons
  for select using (status = 'approved' or owner_id = auth.uid());

drop policy if exists "salons_insert_owner" on public.salons;
create policy "salons_insert_owner" on public.salons
  for insert with check (auth.uid() = owner_id and status = 'pending');

drop policy if exists "salons_update_owner" on public.salons;
create policy "salons_update_owner" on public.salons
  for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- Politiques SERVICES : lecture publique pour salons validés, écriture par propriétaire
drop policy if exists "services_read" on public.services;
create policy "services_read" on public.services
  for select using (
    exists (
      select 1 from public.salons s
      where s.id = salon_id and (s.status = 'approved' or s.owner_id = auth.uid())
    )
  );

drop policy if exists "services_manage_owner" on public.services;
create policy "services_manage_owner" on public.services
  for all using (public.is_salon_owner(salon_id))
  with check (public.is_salon_owner(salon_id));

-- Politiques PORTFOLIO_PHOTOS : lecture publique pour salons validés, écriture par propriétaire
drop policy if exists "portfolio_read" on public.portfolio_photos;
create policy "portfolio_read" on public.portfolio_photos
  for select using (
    exists (
      select 1 from public.salons s
      where s.id = salon_id and (s.status = 'approved' or s.owner_id = auth.uid())
    )
  );

drop policy if exists "portfolio_manage_owner" on public.portfolio_photos;
create policy "portfolio_manage_owner" on public.portfolio_photos
  for all using (public.is_salon_owner(salon_id))
  with check (public.is_salon_owner(salon_id));

-- Politiques TEAM_MEMBERS : table brute réservée au propriétaire (le public passe par team_members_public)
drop policy if exists "team_owner_only" on public.team_members;
create policy "team_owner_only" on public.team_members
  for all using (public.is_salon_owner(salon_id))
  with check (public.is_salon_owner(salon_id));

grant select on public.team_members_public to anon, authenticated;

-- Politiques BOOKINGS : visible uniquement par la cliente concernée ou le propriétaire du salon
drop policy if exists "bookings_select_scoped" on public.bookings;
create policy "bookings_select_scoped" on public.bookings
  for select using (
    client_id = auth.uid() or public.is_salon_owner(salon_id)
  );

drop policy if exists "bookings_insert_authenticated" on public.bookings;
create policy "bookings_insert_authenticated" on public.bookings
  for insert with check (auth.uid() = client_id);

drop policy if exists "bookings_update_owner_or_client" on public.bookings;
create policy "bookings_update_owner_or_client" on public.bookings
  for update using (
    client_id = auth.uid() or public.is_salon_owner(salon_id)
  )
  with check (
    client_id = auth.uid() or public.is_salon_owner(salon_id)
  );
