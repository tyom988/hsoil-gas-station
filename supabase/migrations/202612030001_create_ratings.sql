create table if not exists public.ratings (
  id bigint generated always as identity primary key,
  rating smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now()
);

alter table public.ratings enable row level security;
