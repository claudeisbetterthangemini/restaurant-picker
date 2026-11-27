-- Stage 4: places you know. Each person's areas (ZIP codes), the places they
-- have tried with quick ratings, the full place screen (how they've had it,
-- ratings, dishes, dietary options, good-to-know tags), dietary options
-- confirmed from the matches screen, and menu links shared with everyone.

-- Up to five ZIP codes per person.
alter table public.profiles add column areas text[] not null default '{}';
alter table public.profiles add constraint profiles_areas_check
  check (cardinality(areas) <= 5 and array_to_string(areas, ',') ~ '^([0-9]{5}(,[0-9]{5})*)?$');

-- The dietary options people can confirm, and the good-to-know tags.
create or replace function public.dietary_options()
returns text[] language sql immutable set search_path = '' as $$
  select array['Vegetarian', 'Vegan', 'Pescatarian', 'Gluten-free', 'Dairy-free', 'Egg-free',
               'Nut allergy', 'Shellfish allergy', 'Diabetic-friendly', 'Halal', 'Kosher', 'Low-carb'];
$$;

create or replace function public.good_to_know_tags()
returns text[] language sql immutable set search_path = '' as $$
  select array['good_for_groups', 'good_for_kids', 'quiet', 'loud', 'clean', 'dirty',
               'good_value', 'pricey', 'easy_parking', 'hard_to_park'];
$$;

-- A place someone has tried. Only its owner can read it.
create table public.known_places (
  user_id uuid not null references auth.users(id) on delete cascade,
  place_id text not null check (char_length(place_id) between 1 and 300),
  food smallint check (food between 1 and 5),
  had_dine_in boolean not null default false,
  had_takeout boolean not null default false,
  dine_in_experience smallint check (dine_in_experience between 1 and 5),
  takeout_experience smallint check (takeout_experience between 1 and 5),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, place_id)
);
create index known_places_place on public.known_places (place_id);
create trigger known_places_updated_at before update on public.known_places
  for each row execute function public.set_updated_at();
alter table public.known_places enable row level security;
create policy "Read own known places" on public.known_places
  for select to authenticated using ((select auth.uid()) = user_id);

-- Dishes rated on the place screen (meal ratings stay in dish_ratings).
create table public.known_place_dishes (
  user_id uuid not null,
  place_id text not null,
  dish_id bigint not null references public.dishes(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  primary key (user_id, dish_id),
  foreign key (user_id, place_id) references public.known_places(user_id, place_id) on delete cascade
);
create index known_place_dishes_dish on public.known_place_dishes (dish_id);
create index known_place_dishes_place on public.known_place_dishes (user_id, place_id);
alter table public.known_place_dishes enable row level security;
create policy "Read own place dish ratings" on public.known_place_dishes
  for select to authenticated using ((select auth.uid()) = user_id);

-- "It has enough options for": what each person has seen for themselves.
-- Tables see these as "Alice confirmed gluten-free options".
create table public.place_dietary (
  place_id text not null check (char_length(place_id) between 1 and 300),
  user_id uuid not null references auth.users(id) on delete cascade,
  option text not null,
  created_at timestamptz not null default now(),
  primary key (place_id, user_id, option)
);
create index place_dietary_user on public.place_dietary (user_id);
alter table public.place_dietary enable row level security;
create policy "Read own dietary confirmations" on public.place_dietary
  for select to authenticated using ((select auth.uid()) = user_id);

-- One menu link per place, shared with everyone at any table.
create table public.place_menus (
  place_id text primary key check (char_length(place_id) between 1 and 300),
  url text not null check (url ~* '^https?://[^\s]+$' and char_length(url) <= 500),
  added_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.place_menus enable row level security;
create policy "Signed-in people read menu links" on public.place_menus
  for select to authenticated using (true);

-- Server-only caches for Google details. Google's terms limit how long these
-- can be kept, so a daily job deletes them after 30 days (area lists after a
-- day); the app keeps place ids and people's own data, and fetches the rest
-- again when needed.
create table public.place_cache (
  place_id text primary key,
  name text not null,
  primary_type text,
  types text[] not null default '{}',
  address text,
  maps_uri text,
  website_uri text,
  price_level smallint,
  lat double precision,
  lng double precision,
  fetched_at timestamptz not null default now()
);
create table public.zip_centers (
  zip text primary key check (zip ~ '^[0-9]{5}$'),
  lat double precision not null,
  lng double precision not null,
  fetched_at timestamptz not null default now()
);
create table public.area_cache (
  key text primary key,
  place_ids text[] not null,
  fetched_at timestamptz not null default now()
);
alter table public.place_cache enable row level security;
alter table public.zip_centers enable row level security;
alter table public.area_cache enable row level security;
-- No policies: only the server (service role) uses these.

-- Searches made while browsing places count toward their own daily cap.
alter table public.place_searches add column kind text not null default 'table'
  check (kind in ('table', 'browse'));
create index place_searches_kind_created on public.place_searches (kind, created_at);

-- Meals rated after a table (stage 3) count as tried places.
create or replace function public.feedback_to_known_place()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.known_places as k
    (user_id, place_id, food, had_dine_in, had_takeout, dine_in_experience, takeout_experience, tags)
  values (
    new.user_id, new.place_id, new.food,
    new.mode = 'dine_in', new.mode = 'takeout',
    case when new.mode = 'dine_in' then new.experience end,
    case when new.mode = 'takeout' then new.experience end,
    coalesce((select array_agg(x) from unnest(new.tags) x where x = any (public.good_to_know_tags())), '{}')
  )
  on conflict (user_id, place_id) do update set
    food = excluded.food,
    had_dine_in = k.had_dine_in or excluded.had_dine_in,
    had_takeout = k.had_takeout or excluded.had_takeout,
    dine_in_experience = coalesce(excluded.dine_in_experience, k.dine_in_experience),
    takeout_experience = coalesce(excluded.takeout_experience, k.takeout_experience),
    tags = (select coalesce(array_agg(distinct x), '{}') from unnest(k.tags || excluded.tags) x);
  return new;
end;
$$;
revoke all on function public.feedback_to_known_place() from public, anon, authenticated;

create trigger meal_feedback_to_known_place after insert or update of food, experience, tags on public.meal_feedback
  for each row execute function public.feedback_to_known_place();

-- Meals already rated.
insert into public.known_places (user_id, place_id, food, had_dine_in, had_takeout, dine_in_experience, takeout_experience, tags)
select distinct on (f.user_id, f.place_id)
       f.user_id, f.place_id, f.food,
       bool_or(f.mode = 'dine_in') over w, bool_or(f.mode = 'takeout') over w,
       (array_agg(f.experience) filter (where f.mode = 'dine_in' and f.experience is not null) over w)[1],
       (array_agg(f.experience) filter (where f.mode = 'takeout' and f.experience is not null) over w)[1],
       coalesce((select array_agg(x) from unnest(f.tags) x where x = any (public.good_to_know_tags())), '{}')
from public.meal_feedback f
window w as (partition by f.user_id, f.place_id order by f.updated_at desc
             rows between unbounded preceding and unbounded following)
order by f.user_id, f.place_id, f.updated_at desc
on conflict do nothing;

-- The dish list with how many people entered each dish, from meal ratings
-- and the place screen.
create or replace function public.place_dish_list(p_place text)
returns table (id bigint, name text, ratings int, people int)
language sql stable security definer set search_path = '' as $$
  select d.id, d.name,
         (select count(*) from public.dish_ratings r where r.dish_id = d.id)::int
           + (select count(*) from public.known_place_dishes k where k.dish_id = d.id)::int,
         (select count(*) from (
            select f.user_id from public.dish_ratings r join public.meal_feedback f on f.id = r.feedback_id where r.dish_id = d.id
            union
            select k.user_id from public.known_place_dishes k where k.dish_id = d.id
          ) u)::int
  from public.dishes d
  where d.place_id = p_place
  order by 4 desc, d.name
  limit 300;
$$;

-- Tried it on or off, with an optional food rating (null clears it).
-- Turning it off forgets the quick ratings and dishes for that place.
create or replace function public.set_tried(p_place text, p_tried boolean, p_food int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if coalesce(char_length(p_place), 0) not between 1 and 300 then raise exception 'Unknown place' using errcode = '22023'; end if;
  if p_food is not null and p_food not between 1 and 5 then raise exception 'Ratings are 1 to 5' using errcode = '22023'; end if;
  if not p_tried then
    delete from public.known_places k where k.user_id = v_uid and k.place_id = p_place;
    return;
  end if;
  if (select count(*) from public.known_places k where k.user_id = v_uid) >= 500
     and not exists (select 1 from public.known_places k where k.user_id = v_uid and k.place_id = p_place) then
    raise exception 'That is a lot of places. Remove some first' using errcode = 'P0001';
  end if;
  insert into public.known_places (user_id, place_id, food) values (v_uid, p_place, p_food)
  on conflict (user_id, place_id) do update set food = excluded.food;
end;
$$;

-- Set which dietary options you have seen for yourself at a place.
create or replace function public.confirm_dietary(p_place text, p_options text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if coalesce(char_length(p_place), 0) not between 1 and 300 then raise exception 'Unknown place' using errcode = '22023'; end if;
  if exists (select 1 from unnest(coalesce(p_options, '{}')) x where not (x = any (public.dietary_options()))) then
    raise exception 'Unknown dietary option' using errcode = '22023';
  end if;
  delete from public.place_dietary d
   where d.place_id = p_place and d.user_id = v_uid and not (d.option = any (coalesce(p_options, '{}')));
  insert into public.place_dietary (place_id, user_id, option)
  select p_place, v_uid, x from unnest(coalesce(p_options, '{}')) x
  on conflict do nothing;
end;
$$;

-- Add, change or (with an empty link) remove a place's menu link.
create or replace function public.set_menu_link(p_place text, p_url text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_url text := nullif(trim(coalesce(p_url, '')), '');
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if coalesce(char_length(p_place), 0) not between 1 and 300 then raise exception 'Unknown place' using errcode = '22023'; end if;
  if v_url is null then
    delete from public.place_menus m where m.place_id = p_place;
    return null;
  end if;
  if v_url !~* '^https?://' then v_url := 'https://' || v_url; end if;
  if v_url !~* '^https?://[a-z0-9.-]+\.[a-z]{2,}(:[0-9]+)?([/?#][^\s]*)?$' or char_length(v_url) > 500 then
    raise exception 'That doesn''t look like a web link' using errcode = '22023';
  end if;
  insert into public.place_menus (place_id, url, added_by) values (p_place, v_url, v_uid)
  on conflict (place_id) do update set url = excluded.url, added_by = excluded.added_by, updated_at = now();
  return v_url;
end;
$$;

-- Save the full place screen in one go. p_dishes is a list of
-- {"name": "...", "rating": 1-5}, matched to the shared dish list like meal
-- feedback is. Saving marks the place as tried.
create or replace function public.save_known_place(
  p_place text, p_dine_in boolean, p_takeout boolean, p_food int, p_dine_in_experience int,
  p_takeout_experience int, p_tags text[], p_dishes jsonb, p_dietary text[], p_menu text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_dish jsonb;
  v_name text;
  v_key text;
  v_dish_id bigint;
  v_rating int;
  v_menu text := nullif(trim(coalesce(p_menu, '')), '');
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if coalesce(char_length(p_place), 0) not between 1 and 300 then raise exception 'Unknown place' using errcode = '22023'; end if;
  if (p_food is not null and p_food not between 1 and 5)
     or (p_dine_in_experience is not null and p_dine_in_experience not between 1 and 5)
     or (p_takeout_experience is not null and p_takeout_experience not between 1 and 5) then
    raise exception 'Ratings are 1 to 5' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_tags, '{}')) x where not (x = any (public.good_to_know_tags()))) then
    raise exception 'Unknown tag' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_dishes, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_dishes, '[]'::jsonb)) > 30 then
    raise exception 'Up to 30 dishes' using errcode = '22023';
  end if;

  perform public.set_tried(p_place, true, p_food);
  update public.known_places k set
    had_dine_in = coalesce(p_dine_in, false),
    had_takeout = coalesce(p_takeout, false),
    dine_in_experience = case when coalesce(p_dine_in, false) then p_dine_in_experience end,
    takeout_experience = case when coalesce(p_takeout, false) then p_takeout_experience end,
    tags = coalesce((select array_agg(distinct x) from unnest(p_tags) x), '{}')
  where k.user_id = v_uid and k.place_id = p_place;

  delete from public.known_place_dishes kd where kd.user_id = v_uid and kd.place_id = p_place;
  for v_dish in select * from jsonb_array_elements(coalesce(p_dishes, '[]'::jsonb)) loop
    v_name := left(regexp_replace(trim(coalesce(v_dish ->> 'name', '')), '\s+', ' ', 'g'), 80);
    v_key := public.dish_key(v_name);
    v_rating := nullif(v_dish ->> 'rating', '')::int;
    continue when v_key = '' or v_rating is null;
    if v_rating not between 1 and 5 then raise exception 'Dish ratings are 1 to 5' using errcode = '22023'; end if;
    insert into public.dishes (place_id, name, name_key, created_by)
    values (p_place, v_name, v_key, v_uid)
    on conflict (place_id, name_key) do nothing;
    select d.id into v_dish_id from public.dishes d where d.place_id = p_place and d.name_key = v_key;
    insert into public.known_place_dishes (user_id, place_id, dish_id, rating) values (v_uid, p_place, v_dish_id, v_rating)
    on conflict (user_id, dish_id) do update set rating = excluded.rating;
  end loop;

  perform public.confirm_dietary(p_place, p_dietary);
  -- An empty box leaves someone else's link alone.
  if v_menu is not null then perform public.set_menu_link(p_place, v_menu); end if;
end;
$$;

-- What the place screen shows beyond your own rows: the shared menu link and
-- how many people have confirmed each dietary option.
create or replace function public.place_summary(p_place text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'menu_url', (select m.url from public.place_menus m where m.place_id = p_place),
    'dietary', coalesce((
      select jsonb_agg(jsonb_build_object('option', x.option, 'count', x.n) order by x.option)
      from (select d.option, count(*)::int as n from public.place_dietary d where d.place_id = p_place group by d.option) x
    ), '[]'::jsonb)
  );
$$;

-- For each match at a table you're at: its menu link, and who has confirmed
-- which dietary options. Names are given only for people at this table;
-- anyone else counts as a number.
create or replace function public.table_place_info(p_table uuid)
returns table (place_id text, menu_url text, dietary jsonb, my_dietary text[])
language sql stable security definer set search_path = '' as $$
  with ids as (
    select distinct m ->> 'place_id' as place_id
    from public.tables t cross join lateral jsonb_array_elements(coalesce(t.matches, '[]'::jsonb)) m
    where t.id = p_table and public.is_table_member(p_table)
  )
  select i.place_id,
         (select pm.url from public.place_menus pm where pm.place_id = i.place_id),
         coalesce((
           select jsonb_agg(jsonb_build_object('option', x.option, 'count', x.n, 'names', to_jsonb(x.names)) order by x.option)
           from (
             select d.option, count(*)::int as n,
                    coalesce(array_agg(tm.display_name order by tm.joined_at) filter (where tm.user_id is not null), '{}') as names
             from public.place_dietary d
             left join public.table_members tm on tm.table_id = p_table and tm.user_id = d.user_id
             where d.place_id = i.place_id
             group by d.option
           ) x
         ), '[]'::jsonb),
         coalesce((select array_agg(d.option order by d.option) from public.place_dietary d
                   where d.place_id = i.place_id and d.user_id = (select auth.uid())), '{}')
  from ids i;
$$;

revoke all on function public.place_dish_list(text) from public, anon;
revoke all on function public.set_tried(text, boolean, int) from public, anon;
revoke all on function public.confirm_dietary(text, text[]) from public, anon;
revoke all on function public.set_menu_link(text, text) from public, anon;
revoke all on function public.save_known_place(text, boolean, boolean, int, int, int, text[], jsonb, text[], text) from public, anon;
revoke all on function public.place_summary(text) from public, anon;
revoke all on function public.table_place_info(uuid) from public, anon;
grant execute on function public.place_dish_list(text) to authenticated;
grant execute on function public.set_tried(text, boolean, int) to authenticated;
grant execute on function public.confirm_dietary(text, text[]) to authenticated;
grant execute on function public.set_menu_link(text, text) to authenticated;
grant execute on function public.save_known_place(text, boolean, boolean, int, int, int, text[], jsonb, text[], text) to authenticated;
grant execute on function public.place_summary(text) to authenticated;
grant execute on function public.table_place_info(uuid) to authenticated;

-- Daily: drop Google details older than 30 days and area lists older than a day.
select cron.schedule(
  'places-cache-housekeeping',
  '27 8 * * *',
  $job$
    delete from public.place_cache where fetched_at < now() - interval '30 days';
    delete from public.zip_centers where fetched_at < now() - interval '30 days';
    delete from public.area_cache where fetched_at < now() - interval '1 day';
  $job$
);
