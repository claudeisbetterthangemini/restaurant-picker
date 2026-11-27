-- Stage 3: after the meal. Rating reminders (phone notification, email as
-- the fallback), the feedback forms, the shared dish list and quick tags.

create extension if not exists pg_net;

-- Phones that have said yes to notifications. One row per phone.
create table public.push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "Read own phones" on public.push_subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

-- One reminder per person per table that has chosen. Made automatically when
-- the table decides (1½ hours for dine-in, 1 hour for takeout); each person
-- can change theirs or turn it off.
create table public.meal_reminders (
  table_id uuid not null references public.tables(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  minutes smallint not null check (minutes in (0, 60, 90, 120)),
  remind_at timestamptz,
  claimed_at timestamptz,
  attempts smallint not null default 0,
  sent_at timestamptz,
  sent_by text check (sent_by in ('push', 'email', 'none', 'rated')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (table_id, user_id)
);
create index meal_reminders_due on public.meal_reminders (remind_at) where sent_at is null;
create index meal_reminders_user on public.meal_reminders (user_id);
create trigger meal_reminders_updated_at before update on public.meal_reminders
  for each row execute function public.set_updated_at();
alter table public.meal_reminders enable row level security;
create policy "Read own reminders" on public.meal_reminders
  for select to authenticated using ((select auth.uid()) = user_id);

-- What each person thought of the meal. Only its author can read it; the note
-- in particular is private.
create table public.meal_feedback (
  id uuid primary key default gen_random_uuid(),
  table_id uuid references public.tables(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  place_id text not null,
  mode text not null check (mode in ('dine_in', 'takeout')),
  food smallint not null check (food between 1 and 5),
  experience smallint check (experience between 1 and 5),
  go_again text check (go_again in ('yes', 'sometimes', 'never')),
  options_good text check (options_good in ('yes', 'mixed', 'no')),
  tags text[] not null default '{}' check (cardinality(tags) <= 40),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (table_id, user_id)
);
create index meal_feedback_user on public.meal_feedback (user_id);
create index meal_feedback_place on public.meal_feedback (place_id);
create trigger meal_feedback_updated_at before update on public.meal_feedback
  for each row execute function public.set_updated_at();
alter table public.meal_feedback enable row level security;
create policy "Read own feedback" on public.meal_feedback
  for select to authenticated using ((select auth.uid()) = user_id);

-- The shared dish list: one list per place, built up by everyone who eats
-- there. name_key is the name lower-cased with punctuation and extra spaces
-- removed, so "Chicken Shawarma Bowl" and "chicken shawarma bowl." are one dish.
create table public.dishes (
  id bigint generated always as identity primary key,
  place_id text not null,
  name text not null check (char_length(name) between 1 and 80),
  name_key text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (place_id, name_key)
);
alter table public.dishes enable row level security;
create policy "Signed-in people read the dish list" on public.dishes
  for select to authenticated using (true);

create table public.dish_ratings (
  feedback_id uuid not null references public.meal_feedback(id) on delete cascade,
  dish_id bigint not null references public.dishes(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  primary key (feedback_id, dish_id)
);
create index dish_ratings_dish on public.dish_ratings (dish_id);
alter table public.dish_ratings enable row level security;
create policy "Read own dish ratings" on public.dish_ratings
  for select to authenticated using (
    exists (select 1 from public.meal_feedback f where f.id = feedback_id and f.user_id = (select auth.uid()))
  );

create or replace function public.dish_key(p_name text)
returns text language sql immutable set search_path = '' as $$
  select trim(regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9 ]+', ' ', 'g'), '\s+', ' ', 'g'));
$$;

-- When a table decides, everyone at it gets the default reminder.
create or replace function public.make_meal_reminders()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_minutes int := case when new.mode = 'takeout' then 60 else 90 end;
begin
  insert into public.meal_reminders (table_id, user_id, minutes, remind_at)
  select new.id, tm.user_id, v_minutes, coalesce(new.decided_at, now()) + make_interval(mins => v_minutes)
  from public.table_members tm where tm.table_id = new.id
  on conflict (table_id, user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.make_meal_reminders() from public, anon, authenticated;

create trigger tables_make_meal_reminders after update of status on public.tables
  for each row when (new.status = 'decided' and old.status is distinct from 'decided')
  execute function public.make_meal_reminders();

-- Save this phone for notifications. A phone that moves to another account
-- moves with it.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, v_uid, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  -- Ten phones each is plenty; drop the oldest beyond that.
  delete from public.push_subscriptions s
   where s.user_id = v_uid
     and s.endpoint not in (select s2.endpoint from public.push_subscriptions s2
                            where s2.user_id = v_uid order by s2.created_at desc limit 10);
end;
$$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id = (select auth.uid());
$$;

-- Change or turn off your reminder for a table that has chosen. The time
-- counts from now ("In 1 hour").
create or replace function public.set_reminder(p_table uuid, p_minutes int)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_at timestamptz;
begin
  if p_minutes not in (0, 60, 90, 120) then raise exception 'Unknown reminder time' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.tables t join public.table_members tm on tm.table_id = t.id
    where t.id = p_table and tm.user_id = v_uid and t.status = 'decided'
  ) then
    raise exception 'You can set a reminder once your table has chosen' using errcode = '42501';
  end if;
  v_at := case when p_minutes = 0 then null else now() + make_interval(mins => p_minutes) end;
  insert into public.meal_reminders (table_id, user_id, minutes, remind_at)
  values (p_table, v_uid, p_minutes, v_at)
  on conflict (table_id, user_id) do update
    set minutes = excluded.minutes, remind_at = excluded.remind_at,
        claimed_at = null, attempts = 0, sent_at = null, sent_by = null;
  return v_at;
end;
$$;

-- The dishes people have rated at a place, most rated first.
create or replace function public.place_dishes(p_place text)
returns table (id bigint, name text, ratings int)
language sql stable security definer set search_path = '' as $$
  select d.id, d.name, count(r.dish_id)::int
  from public.dishes d left join public.dish_ratings r on r.dish_id = d.id
  where d.place_id = p_place
  group by d.id
  order by count(r.dish_id) desc, d.name
  limit 300;
$$;

-- Save (or update) your feedback for a table. p_dishes is a list of
-- {"name": "...", "rating": 1-5}; a name that matches a dish already on the
-- place's list (ignoring case and punctuation) joins it, otherwise it's added.
create or replace function public.save_feedback(
  p_table uuid, p_food int, p_experience int, p_go_again text, p_options_good text,
  p_tags text[], p_note text, p_dishes jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_table public.tables;
  v_id uuid;
  v_dish jsonb;
  v_name text;
  v_key text;
  v_dish_id bigint;
  v_rating int;
begin
  select t.* into v_table from public.tables t join public.table_members tm on tm.table_id = t.id
  where t.id = p_table and tm.user_id = v_uid;
  if v_table.id is null then raise exception 'You are not at this table' using errcode = '42501'; end if;
  if v_table.status <> 'decided' or v_table.chosen_place_id is null then
    raise exception 'You can rate the meal once your table has chosen' using errcode = 'P0001';
  end if;
  if p_food is null then raise exception 'Rate the food first' using errcode = '22023'; end if;
  if exists (select 1 from unnest(coalesce(p_tags, '{}')) x where x !~ '^[a-z0-9_]{1,40}$') then
    raise exception 'Unknown tag' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_dishes, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_dishes, '[]'::jsonb)) > 20 then
    raise exception 'Up to 20 dishes' using errcode = '22023';
  end if;

  insert into public.meal_feedback as f
    (table_id, user_id, place_id, mode, food, experience, go_again, options_good, tags, note)
  values (p_table, v_uid, v_table.chosen_place_id, v_table.mode, p_food, p_experience,
          nullif(p_go_again, ''), nullif(p_options_good, ''),
          coalesce((select array_agg(distinct x) from unnest(p_tags) x), '{}'),
          nullif(left(trim(coalesce(p_note, '')), 1000), ''))
  on conflict (table_id, user_id) do update
    set food = excluded.food, experience = excluded.experience, go_again = excluded.go_again,
        options_good = excluded.options_good, tags = excluded.tags, note = excluded.note
  returning f.id into v_id;

  delete from public.dish_ratings r where r.feedback_id = v_id;
  for v_dish in select * from jsonb_array_elements(coalesce(p_dishes, '[]'::jsonb)) loop
    v_name := left(regexp_replace(trim(coalesce(v_dish ->> 'name', '')), '\s+', ' ', 'g'), 80);
    v_key := public.dish_key(v_name);
    v_rating := nullif(v_dish ->> 'rating', '')::int;
    continue when v_key = '' or v_rating is null;
    if v_rating not between 1 and 5 then raise exception 'Dish ratings are 1 to 5' using errcode = '22023'; end if;
    insert into public.dishes (place_id, name, name_key, created_by)
    values (v_table.chosen_place_id, v_name, v_key, v_uid)
    on conflict (place_id, name_key) do nothing;
    select d.id into v_dish_id from public.dishes d where d.place_id = v_table.chosen_place_id and d.name_key = v_key;
    insert into public.dish_ratings (feedback_id, dish_id, rating) values (v_id, v_dish_id, v_rating)
    on conflict (feedback_id, dish_id) do update set rating = excluded.rating;
  end loop;

  -- No need to remind someone who has already rated.
  update public.meal_reminders r set sent_at = coalesce(r.sent_at, now()), sent_by = coalesce(r.sent_by, 'rated')
   where r.table_id = p_table and r.user_id = v_uid;
  return v_id;
end;
$$;

-- Meals from the last week you haven't rated yet, for the home screen.
create or replace function public.meals_to_rate()
returns table (table_id uuid, place_name text, mode text, decided_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id,
         (select m ->> 'name' from jsonb_array_elements(t.matches) m where m ->> 'place_id' = t.chosen_place_id limit 1),
         t.mode, t.decided_at
  from public.tables t join public.table_members tm on tm.table_id = t.id
  where tm.user_id = (select auth.uid())
    and t.status = 'decided' and t.chosen_place_id is not null
    and t.decided_at > now() - interval '7 days'
    and not exists (select 1 from public.meal_feedback f where f.table_id = t.id and f.user_id = tm.user_id)
  order by t.decided_at desc
  limit 5;
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
revoke all on function public.remove_push_subscription(text) from public, anon;
revoke all on function public.set_reminder(uuid, int) from public, anon;
revoke all on function public.place_dishes(text) from public, anon;
revoke all on function public.save_feedback(uuid, int, int, text, text, text[], text, jsonb) from public, anon;
revoke all on function public.meals_to_rate() from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;
grant execute on function public.set_reminder(uuid, int) to authenticated;
grant execute on function public.place_dishes(text) to authenticated;
grant execute on function public.save_feedback(uuid, int, int, text, text, text[], text, jsonb) to authenticated;
grant execute on function public.meals_to_rate() to authenticated;

-- Server side (the send-reminders function, using the service role).

-- Hands out reminders that are due, each to one sender at a time. A claim
-- that hasn't finished in 5 minutes can be taken again, up to 3 tries.
-- Reminders more than 12 hours late are dropped rather than sent.
create or replace function public.claim_due_reminders(p_limit int default 25)
returns table (table_id uuid, user_id uuid, email text, place_name text, mode text, rated boolean)
language plpgsql security definer set search_path = '' as $$
begin
  update public.meal_reminders r set sent_at = now(), sent_by = 'none'
   where r.sent_at is null and r.remind_at < now() - interval '12 hours';

  return query
  with due as (
    select r.table_id, r.user_id from public.meal_reminders r
    where r.sent_at is null and r.remind_at is not null and r.remind_at <= now()
      and r.attempts < 3 and (r.claimed_at is null or r.claimed_at < now() - interval '5 minutes')
    order by r.remind_at
    limit p_limit
    for update skip locked
  ), claimed as (
    update public.meal_reminders r set claimed_at = now(), attempts = r.attempts + 1
    from due where r.table_id = due.table_id and r.user_id = due.user_id
    returning r.table_id, r.user_id
  )
  select c.table_id, c.user_id, u.email::text,
         (select m ->> 'name' from jsonb_array_elements(t.matches) m where m ->> 'place_id' = t.chosen_place_id limit 1),
         t.mode,
         exists (select 1 from public.meal_feedback f where f.table_id = c.table_id and f.user_id = c.user_id)
  from claimed c
  join public.tables t on t.id = c.table_id
  join auth.users u on u.id = c.user_id;
end;
$$;

create or replace function public.finish_reminder(p_table uuid, p_user uuid, p_sent_by text)
returns void language sql security definer set search_path = '' as $$
  update public.meal_reminders r
     set sent_at = case when p_sent_by is null then null else now() end,
         sent_by = p_sent_by,
         claimed_at = null,
         -- Out of tries: give up quietly.
         remind_at = case when p_sent_by is null and r.attempts >= 3 then null else r.remind_at end
   where r.table_id = p_table and r.user_id = p_user;
$$;

-- The scheduled job proves itself with a secret kept in Vault.
create or replace function public.check_reminders_secret(p_secret text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets s
                 where s.name = 'reminders_cron_secret' and s.decrypted_secret = p_secret);
$$;

revoke all on function public.claim_due_reminders(int) from public, anon, authenticated;
revoke all on function public.finish_reminder(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.check_reminders_secret(text) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(int) to service_role;
grant execute on function public.finish_reminder(uuid, uuid, text) to service_role;
grant execute on function public.check_reminders_secret(text) to service_role;

-- The secret itself, made once.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'reminders_cron_secret',
                           'Lets the reminder job call the send-reminders function')
where not exists (select 1 from vault.secrets where name = 'reminders_cron_secret');

-- Every minute: if any reminder is due, wake the send-reminders function.
-- Most minutes nothing is due and nothing is called.
select cron.schedule(
  'meal-reminders',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://pjerdqcfsdlsftuuoves.supabase.co/functions/v1/send-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-reminders-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_cron_secret')
      ),
      body := '{"action":"due"}'::jsonb,
      timeout_milliseconds := 30000
    )
    where exists (
      select 1 from public.meal_reminders r
      where r.sent_at is null and r.remind_at <= now() and r.attempts < 3
        and (r.claimed_at is null or r.claimed_at < now() - interval '5 minutes')
    );
  $job$
);
