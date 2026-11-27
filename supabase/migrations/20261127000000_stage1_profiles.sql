create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 60),
  dietary text[] not null default '{}',
  severe_allergy boolean not null default false,
  favorite_cuisines text[] not null default '{}',
  skip_cuisines text[] not null default '{}',
  pickiness text check (pickiness in ('not_picky','somewhat','very_picky')),
  spice text check (spice in ('mild','medium','hot')),
  familiarity text check (familiarity in ('known','mix','new')),
  distance text check (distance in ('walkable','short_drive','anywhere')),
  lean text check (lean in ('healthy','comfort','either')),
  budget smallint check (budget between 1 and 3),
  preferences_saved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Insert own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "Update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
