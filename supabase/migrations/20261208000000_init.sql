-- Gelir Gider veritabanı. Her satır sahibine aittir; kimse başkasının verisini göremez (RLS).

create table public.categories (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('expense', 'income')),
  name text not null,
  color text not null default '#6B7280',
  sort int not null default 50,
  created_at timestamptz not null default now()
);

create table public.series (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  chain_id uuid not null,
  kind text not null check (kind in ('expense', 'income')),
  name text not null,
  category_id uuid references public.categories(id) on delete set null,
  currency text not null default 'TRY',
  amount numeric(14, 2) not null,
  start_date date not null,
  end_date date,
  freq text not null check (freq in ('once', 'weekly', 'monthly', 'yearly')),
  interval int not null default 1,
  card_paid boolean not null default false,
  notify boolean not null default true,
  note text,
  created_at timestamptz not null default now()
);
create index on public.series (user_id);
create index on public.series (chain_id);

create table public.entries (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  series_id uuid not null references public.series(id) on delete cascade,
  due_date date not null,
  date date,
  amount numeric(14, 2),
  name text,
  category_id uuid references public.categories(id) on delete set null,
  skipped boolean not null default false,
  constraint entries_occ_unique unique (series_id, due_date) deferrable initially deferred
);
create index on public.entries (user_id);

create table public.payments (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  series_id uuid not null references public.series(id) on delete cascade,
  due_date date not null,
  amount numeric(14, 2) not null,
  paid_on date not null,
  created_at timestamptz not null default now()
);
create index on public.payments (user_id);
create index on public.payments (series_id, due_date);

create table public.savings (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  asset text not null check (asset in ('TRY', 'USD', 'EUR', 'XAU')),
  amount numeric(16, 4) not null,
  date date not null,
  rate numeric(16, 4) not null,
  note text,
  created_at timestamptz not null default now()
);
create index on public.savings (user_id);

create table public.settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

-- Aynı bildirimi iki kez göndermemek için kayıt (sadece sunucu yazar).
create table public.notification_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, slot)
);

-- Satır düzeyinde güvenlik: herkes yalnızca kendi satırlarını görür/değiştirir.
do $$
declare t text;
begin
  foreach t in array array['categories', 'series', 'entries', 'payments', 'savings', 'settings', 'push_subscriptions']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;
alter table public.notification_log enable row level security;

-- Uygulamanın (giriş yapmış kullanıcının) tablolara erişimi; satırları yukarıdaki kurallar süzer.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.categories, public.series, public.entries, public.payments,
  public.savings, public.settings, public.push_subscriptions to authenticated;
grant all on all tables in schema public to service_role;
