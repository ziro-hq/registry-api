-- Ziro registry schema. Apply in the Supabase SQL editor or with `supabase db push`.

create extension if not exists pgcrypto;

create table public.creators (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  github_handle    text unique,
  stellar_address  text not null check (stellar_address ~ '^G[A-Z2-7]{55}$'),
  created_at       timestamptz not null default now()
);

create type public.skill_status as enum ('pending', 'verified', 'flagged');

create table public.skills (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name          text not null,
  description   text not null,
  creator_id    uuid not null references public.creators(id) on delete restrict,
  skill_md_url  text not null check (skill_md_url like 'https://%'),
  endpoint_url  text not null check (endpoint_url like 'https://%' or endpoint_url like 'http://localhost%'),
  http_method   text not null default 'POST' check (http_method in ('GET', 'POST')),
  price_usdc    numeric(12, 7) not null check (price_usdc > 0),
  network       text not null default 'stellar:testnet',
  status        public.skill_status not null default 'pending',
  scan_result   jsonb,
  verified_at   timestamptz,
  created_at    timestamptz not null default now()
);

create index skills_creator_id_idx on public.skills (creator_id);

create table public.calls (
  id             uuid primary key default gen_random_uuid(),
  skill_id       uuid not null references public.skills(id) on delete cascade,
  payer_address  text,
  amount_usdc    numeric(12, 7) not null,
  tx_hash        text unique,           -- null when the call failed and the payment was not settled
  status_code    integer not null,
  latency_ms     integer not null,
  created_at     timestamptz not null default now()
);

create index calls_skill_id_created_at_idx on public.calls (skill_id, created_at desc);

-- Paid (settled) call counts per skill, for the listing page.
create view public.skill_call_counts with (security_invoker = true) as
  select s.id as skill_id, s.slug, count(c.tx_hash) as paid_calls
  from public.skills s
  left join public.calls c on c.skill_id = s.id and c.tx_hash is not null
  group by s.id, s.slug;

-- RLS on, no policies: only the service role (used by skills-api and registry-api) can read or write.
-- The web app reads through registry-api, never directly.
alter table public.creators enable row level security;
alter table public.skills   enable row level security;
alter table public.calls    enable row level security;
