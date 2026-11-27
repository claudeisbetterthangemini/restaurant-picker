-- Stage 2: tables, members, picks and the decision.
-- Everything a client changes goes through the functions below; the tables
-- themselves are read-only to clients (row level security, select only).

create table public.tables (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-HJ-NP-Z]{4}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  active boolean not null default true,
  status text not null default 'gathering'
    check (status in ('gathering', 'searching', 'picking', 'decided')),
  postcode text check (char_length(postcode) <= 12),
  mode text not null default 'dine_in' check (mode in ('dine_in', 'takeout')),
  -- The three matches: place ids plus the display details fetched for this
  -- table. Details are trimmed back to ids after 30 days (see the cron job).
  matches jsonb,
  sample boolean not null default false,
  search_error text,
  chosen_place_id text,
  searched_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A code is only reserved while its table is active (about a day).
create unique index tables_active_code on public.tables (code) where active;
create index tables_host on public.tables (host_id);

create trigger tables_updated_at before update on public.tables
  for each row execute function public.set_updated_at();

create table public.table_members (
  table_id uuid not null references public.tables(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) <= 60),
  first_pick text,
  second_pick text,
  picked_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (table_id, user_id),
  check (first_pick is null or second_pick is null or first_pick <> second_pick)
);

create index table_members_user on public.table_members (user_id);

-- Searches against Google, for the daily safety cap. Server use only.
create table public.place_searches (
  id bigint generated always as identity primary key,
  table_id uuid references public.tables(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  sample boolean not null default false,
  google_calls smallint not null default 0,
  created_at timestamptz not null default now()
);

alter table public.tables enable row level security;
alter table public.table_members enable row level security;
alter table public.place_searches enable row level security;

create or replace function public.is_table_member(p_table uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.table_members m
    where m.table_id = p_table and m.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_table_member(uuid) from public, anon;
grant execute on function public.is_table_member(uuid) to authenticated;

create policy "Members read their tables" on public.tables
  for select to authenticated using (public.is_table_member(id));

create policy "Members read who is at their tables" on public.table_members
  for select to authenticated using (public.is_table_member(table_id));

-- No policies on place_searches: only the server (service role) touches it.

-- Start a table: the caller becomes its host and first member.
create or replace function public.create_table()
returns public.tables
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text;
  v_code text;
  v_row public.tables;
  v_letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_try int := 0;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;

  select nullif(trim(p.display_name), '') into v_name
  from public.profiles p where p.id = v_uid and p.preferences_saved_at is not null;
  if v_name is null then raise exception 'Save your preferences first' using errcode = 'P0001'; end if;

  loop
    v_try := v_try + 1;
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(v_letters, 1 + floor(random() * length(v_letters))::int, 1);
    end loop;
    begin
      insert into public.tables (code, host_id) values (v_code, v_uid) returning * into v_row;
      exit;
    exception when unique_violation then
      if v_try >= 20 then raise; end if;
    end;
  end loop;

  insert into public.table_members (table_id, user_id, display_name) values (v_row.id, v_uid, v_name);
  return v_row;
end;
$$;

-- Join an active table by its code. Joining twice is harmless.
create or replace function public.join_table(p_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text;
  v_table public.tables;
  v_count int;
begin
  if v_uid is null then raise exception 'Sign in first' using errcode = '28000'; end if;

  select nullif(trim(p.display_name), '') into v_name
  from public.profiles p where p.id = v_uid and p.preferences_saved_at is not null;
  if v_name is null then raise exception 'Save your preferences first' using errcode = 'P0001'; end if;

  select * into v_table from public.tables t
  where t.active and t.code = upper(trim(coalesce(p_code, '')));
  if v_table.id is null then
    raise exception 'No open table has that code' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.table_members m where m.table_id = v_table.id and m.user_id = v_uid) then
    return v_table.id;
  end if;

  if v_table.status = 'decided' then
    raise exception 'That table has already chosen' using errcode = 'P0001';
  end if;

  select count(*) into v_count from public.table_members m where m.table_id = v_table.id;
  if v_count >= 12 then raise exception 'That table is full' using errcode = 'P0001'; end if;

  insert into public.table_members (table_id, user_id, display_name) values (v_table.id, v_uid, v_name);
  return v_table.id;
end;
$$;

-- The host sets the area and whether it's dine-in or takeout.
create or replace function public.set_table_setup(p_table uuid, p_postcode text, p_mode text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_mode not in ('dine_in', 'takeout') then raise exception 'Unknown mode' using errcode = '22023'; end if;
  update public.tables t
     set postcode = nullif(left(upper(trim(coalesce(p_postcode, ''))), 12), ''),
         mode = p_mode
   where t.id = p_table and t.host_id = (select auth.uid()) and t.status = 'gathering';
  if not found then raise exception 'Only the host can change this before the search' using errcode = '42501'; end if;
end;
$$;

-- Work out the winner: a 1st pick is 2 points, a 2nd pick 1; ties go to the
-- better overall match (higher score from the search).
create or replace function public.decide_table_internal(p_table uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_winner text;
begin
  select m.value ->> 'place_id' into v_winner
  from public.tables t
  cross join lateral jsonb_array_elements(t.matches) m
  left join lateral (
    select coalesce(sum(case when tm.first_pick = m.value ->> 'place_id' then 2
                             when tm.second_pick = m.value ->> 'place_id' then 1 else 0 end), 0) as points
    from public.table_members tm where tm.table_id = t.id
  ) p on true
  where t.id = p_table
  order by p.points desc, (m.value ->> 'score')::numeric desc nulls last
  limit 1;

  update public.tables t
     set status = 'decided', chosen_place_id = v_winner, decided_at = now()
   where t.id = p_table and t.status = 'picking';
end;
$$;

revoke all on function public.decide_table_internal(uuid) from public, anon, authenticated;

-- Save the caller's two picks. When everyone at the table has both picks in,
-- the table is decided straight away.
create or replace function public.set_picks(p_table uuid, p_first text, p_second text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_table public.tables;
  v_ids text[];
begin
  select * into v_table from public.tables t where t.id = p_table;
  if v_table.id is null or not public.is_table_member(p_table) then
    raise exception 'You are not at this table' using errcode = '42501';
  end if;
  if v_table.status <> 'picking' then
    raise exception 'Picking has closed for this table' using errcode = 'P0001';
  end if;

  select array_agg(m ->> 'place_id') into v_ids from jsonb_array_elements(v_table.matches) m;
  if (p_first is not null and not (p_first = any (v_ids)))
     or (p_second is not null and not (p_second = any (v_ids))) then
    raise exception 'That place is not one of the matches' using errcode = '22023';
  end if;
  if p_first is null and p_second is not null then
    raise exception 'Choose a 1st pick first' using errcode = '22023';
  end if;
  if p_first = p_second then
    raise exception 'Your two picks must be different' using errcode = '22023';
  end if;

  update public.table_members tm
     set first_pick = p_first, second_pick = p_second,
         picked_at = case when p_second is not null then now() else null end
   where tm.table_id = p_table and tm.user_id = v_uid;

  -- With fewer than two matches a single pick is all anyone can make.
  if not exists (
    select 1 from public.table_members tm
    where tm.table_id = p_table
      and (tm.first_pick is null or (tm.second_pick is null and coalesce(array_length(v_ids, 1), 0) >= 2))
  ) then
    perform public.decide_table_internal(p_table);
  end if;
end;
$$;

-- The host can settle it with the picks so far, if someone wandered off.
create or replace function public.decide_now(p_table uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.tables t
    where t.id = p_table and t.host_id = (select auth.uid()) and t.status = 'picking'
  ) then
    raise exception 'Only the host can decide now' using errcode = '42501';
  end if;
  if not exists (select 1 from public.table_members tm where tm.table_id = p_table and tm.first_pick is not null) then
    raise exception 'Nobody has picked yet' using errcode = 'P0001';
  end if;
  perform public.decide_table_internal(p_table);
end;
$$;

-- The host can go back and search again (clears everyone's picks).
create or replace function public.reset_search(p_table uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.tables t
     set status = 'gathering', matches = null, sample = false, search_error = null, searched_at = null
   where t.id = p_table and t.host_id = (select auth.uid()) and t.status in ('picking', 'searching');
  if not found then raise exception 'Only the host can search again before the table decides' using errcode = '42501'; end if;
  update public.table_members tm set first_pick = null, second_pick = null, picked_at = null where tm.table_id = p_table;
end;
$$;

revoke all on function public.create_table() from public, anon;
revoke all on function public.join_table(text) from public, anon;
revoke all on function public.set_table_setup(uuid, text, text) from public, anon;
revoke all on function public.set_picks(uuid, text, text) from public, anon;
revoke all on function public.decide_now(uuid) from public, anon;
revoke all on function public.reset_search(uuid) from public, anon;
grant execute on function public.create_table() to authenticated;
grant execute on function public.join_table(text) to authenticated;
grant execute on function public.set_table_setup(uuid, text, text) to authenticated;
grant execute on function public.set_picks(uuid, text, text) to authenticated;
grant execute on function public.decide_now(uuid) to authenticated;
grant execute on function public.reset_search(uuid) to authenticated;

-- Live updates: people appearing as they join, picks, and the decision.
alter publication supabase_realtime add table public.tables, public.table_members;

-- Housekeeping, once a day: free up codes of tables older than a day, and
-- trim stored Google details back to place ids after 30 days.
create extension if not exists pg_cron;

select cron.schedule(
  'tables-housekeeping',
  '17 8 * * *',
  $job$
    update public.tables set active = false
     where active and created_at < now() - interval '1 day';
    update public.tables
       set matches = (
         select jsonb_agg(jsonb_build_object('place_id', m ->> 'place_id', 'score', m -> 'score'))
         from jsonb_array_elements(matches) m
       )
     where matches is not null
       and created_at < now() - interval '30 days'
       and exists (select 1 from jsonb_array_elements(matches) m where m ? 'name');
  $job$
);
