-- Add service-level rating support and an editable service catalogue.
-- Existing ratings remain intact and keep service_id = NULL.

begin;

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_hy text not null check (length(trim(name_hy)) between 1 and 120),
  name_en text not null check (length(trim(name_en)) between 1 and 120),
  name_ru text not null check (length(trim(name_ru)) between 1 and 120),
  description_hy text not null default '' check (length(description_hy) <= 240),
  description_en text not null default '' check (length(description_en) <= 240),
  description_ru text not null default '' check (length(description_ru) <= 240),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.services (slug, name_hy, name_en, name_ru, description_hy, description_en, description_ru, sort_order)
values
  ('fueling', 'Վառելիքի լիցքավորում', 'Fuel service', 'Заправка', 'Վառելիքի լիցքավորում HS OIL-ում։', 'Fuel service at HS OIL.', 'Заправка в HS OIL.', 10),
  ('diesel-euro', 'Դիզել Euro', 'Euro diesel', 'Дизель Euro', 'Դիզել Euro վառելիք։', 'Euro diesel fuel.', 'Дизельное топливо Euro.', 20),
  ('regular-petrol', 'Ռեգուլյար բենզին', 'Regular petrol', 'Бензин Regular', 'Ռեգուլյար բենզին։', 'Regular petrol.', 'Бензин Regular.', 30),
  ('premium-petrol', 'Պրեմիում բենզին', 'Premium petrol', 'Бензин Premium', 'Պրեմիում բենզին։', 'Premium petrol.', 'Бензин Premium.', 40),
  ('lpg', 'Հեղուկ գազ', 'LPG', 'Сжиженный газ', 'Հեղուկ գազի լիցքավորում։', 'LPG refuelling.', 'Заправка сжиженным газом.', 50),
  ('waiting-room', 'Սպասասրահ', 'Waiting room', 'Зал ожидания', 'Հանգստի և սպասելու տարածք։', 'A place to wait and rest.', 'Место для ожидания и отдыха.', 60),
  ('coffee-machine', 'Սուրճի ապարատ', 'Coffee machine', 'Кофейный аппарат', 'Սուրճ ճանապարհին։', 'Coffee for the road.', 'Кофе в дорогу.', 70),
  ('free-restroom', 'Անվճար զուգարան', 'Free restroom', 'Бесплатный туалет', 'Անվճար հասանելի է այցելուներին։', 'Free for visitors.', 'Бесплатно для посетителей.', 80),
  ('payment-options', 'Վճարման եղանակներ', 'Payment options', 'Способы оплаты', 'Կանխիկ և անկանխիկ վճարում։', 'Cash and cashless payments.', 'Наличная и безналичная оплата.', 90)
on conflict (slug) do nothing;

alter table public.ratings
  add column if not exists service_id uuid;

do $migration$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'ratings_service_id_fkey'
      and conrelid = 'public.ratings'::regclass
  ) then
    alter table public.ratings
      add constraint ratings_service_id_fkey
      foreign key (service_id) references public.services(id)
      on delete set null;
  end if;
end
$migration$;

create index if not exists ratings_service_created_at_idx
  on public.ratings (service_id, created_at desc);

alter table public.services enable row level security;
alter table public.ratings enable row level security;

drop policy if exists active_services_public_read on public.services;
create policy active_services_public_read
  on public.services
  for select
  to anon, authenticated
  using (is_active = true);

-- The public may list active services, but all rating reads and writes go
-- through Edge Functions. Admin access is checked server-side by the configured Auth user UUID.
revoke all on table public.ratings from anon, authenticated;
revoke all on table public.services from anon, authenticated;
grant select on table public.services to anon, authenticated;
grant all on table public.ratings, public.services to service_role;

commit;

