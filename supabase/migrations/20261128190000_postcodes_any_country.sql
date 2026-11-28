-- Postcodes from any country. US ZIP codes keep working exactly as before;
-- other countries' postcodes are allowed too, with the country saved beside
-- them. Additive only, so the app version from before this keeps working.

-- Tables: where the table is eating.
alter table public.tables add column if not exists country text not null default 'US'
  check (country ~ '^[A-Z]{2}$');
alter table public.tables drop constraint if exists tables_zip_code_check;
alter table public.tables add constraint tables_zip_code_check
  check (zip_code ~ '^[A-Z0-9][A-Z0-9 -]{1,11}$');

-- Profiles: the person's country (null = go by their phone's setting).
alter table public.profiles add column if not exists country text
  check (country is null or country ~ '^[A-Z]{2}$');

-- Areas: plain 5 digits are US ZIP codes, others are saved as "GB:SW1A 1AA".
create or replace function public.areas_ok(p_areas text[])
returns boolean
language sql immutable set search_path = ''
as $$
  select cardinality(p_areas) <= 5
     and not exists (
       select 1 from unnest(p_areas) a
        where a !~ '^([0-9]{5}|[A-Z]{2}:[A-Z0-9][A-Z0-9 -]{1,11})$'
     );
$$;
alter table public.profiles drop constraint if exists profiles_areas_check;
alter table public.profiles add constraint profiles_areas_check check (public.areas_ok(areas));

-- Cached postcode locations: US keys stay plain, others "GB:SW1A 1AA".
alter table public.zip_centers drop constraint if exists zip_centers_zip_check;
alter table public.zip_centers add constraint zip_centers_zip_check
  check (zip ~ '^([0-9]{5}|[A-Z]{2}:[A-Z0-9][A-Z0-9 -]{1,11})$');

-- Table setup with a country. The old three-argument version (US only) stays
-- for the app version from before this.
create or replace function public.set_table_setup(p_table uuid, p_zip_code text, p_mode text, p_country text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_zip text := nullif(upper(regexp_replace(trim(coalesce(p_zip_code, '')), '\s+', ' ', 'g')), '');
  v_country text := upper(trim(coalesce(p_country, '')));
begin
  if p_mode not in ('dine_in', 'takeout') then raise exception 'Unknown mode' using errcode = '22023'; end if;
  if v_country !~ '^[A-Z]{2}$' then raise exception 'Unknown country' using errcode = '22023'; end if;
  if v_zip is not null then
    if v_country in ('US', 'PR', 'GU', 'VI', 'AS', 'MP') and v_zip !~ '^[0-9]{5}$' then
      raise exception 'Enter a 5-digit ZIP code' using errcode = '22023';
    elsif v_zip !~ '^[A-Z0-9][A-Z0-9 -]{1,11}$' then
      raise exception 'Check the postcode' using errcode = '22023';
    end if;
  end if;
  update public.tables t
     set zip_code = v_zip, mode = p_mode, country = v_country
   where t.id = p_table and t.host_id = (select auth.uid()) and t.status = 'gathering';
  if not found then raise exception 'Only the host can change this before the search' using errcode = '42501'; end if;
end;
$$;

revoke all on function public.set_table_setup(uuid, text, text, text) from public, anon;
grant execute on function public.set_table_setup(uuid, text, text, text) to authenticated;
