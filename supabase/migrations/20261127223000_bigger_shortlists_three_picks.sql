-- Smaller tables get a longer shortlist. Two or three people get three picks
-- each; someone on their own just chooses one place.
-- How many picks each person gets is fixed when the search runs, along with
-- how many matches were shortlisted.
alter table public.tables
  add column pick_count smallint not null default 2 check (pick_count between 1 and 3);

alter table public.table_members add column third_pick text;
alter table public.table_members add constraint table_members_third_pick_distinct
  check (third_pick is null
         or ((first_pick is null or third_pick <> first_pick)
             and (second_pick is null or third_pick <> second_pick)));

-- Work out the winner. With two picks each: 1st is 2 points, 2nd is 1.
-- With three picks each: 1st is 3 points, 2nd is 2, 3rd is 1. Alone, the one
-- choice wins.
-- Ties go to the better overall match (higher score from the search).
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
    select coalesce(sum(case when tm.first_pick = m.value ->> 'place_id' then t.pick_count
                             when tm.second_pick = m.value ->> 'place_id' then t.pick_count - 1
                             when tm.third_pick = m.value ->> 'place_id' then t.pick_count - 2
                             else 0 end), 0) as points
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

-- Save the caller's picks. When everyone at the table has all their picks in,
-- the table is decided straight away.
drop function public.set_picks(uuid, text, text);

create or replace function public.set_picks(p_table uuid, p_first text, p_second text, p_third text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_table public.tables;
  v_ids text[];
  v_needed int;
begin
  select * into v_table from public.tables t where t.id = p_table;
  if v_table.id is null or not public.is_table_member(p_table) then
    raise exception 'You are not at this table' using errcode = '42501';
  end if;
  if v_table.status <> 'picking' then
    raise exception 'Picking has closed for this table' using errcode = 'P0001';
  end if;

  select array_agg(m ->> 'place_id') into v_ids from jsonb_array_elements(v_table.matches) m;
  v_needed := least(v_table.pick_count, coalesce(array_length(v_ids, 1), 0));

  if (p_first is not null and not (p_first = any (v_ids)))
     or (p_second is not null and not (p_second = any (v_ids)))
     or (p_third is not null and not (p_third = any (v_ids))) then
    raise exception 'That place is not one of the matches' using errcode = '22023';
  end if;
  if (p_first is null and p_second is not null) or (p_second is null and p_third is not null) then
    raise exception 'Choose your picks in order' using errcode = '22023';
  end if;
  if (p_third is not null and v_needed < 3) or (p_second is not null and v_needed < 2) then
    raise exception 'That is more picks than this table gets' using errcode = '22023';
  end if;
  if p_first = p_second or p_first = p_third or p_second = p_third then
    raise exception 'Your picks must be different' using errcode = '22023';
  end if;

  update public.table_members tm
     set first_pick = p_first, second_pick = p_second, third_pick = p_third,
         picked_at = case
           when (case when p_third is not null then 3 when p_second is not null then 2
                      when p_first is not null then 1 else 0 end) >= v_needed then now()
           else null end
   where tm.table_id = p_table and tm.user_id = v_uid;

  if not exists (
    select 1 from public.table_members tm
    where tm.table_id = p_table
      and (case when tm.third_pick is not null then 3 when tm.second_pick is not null then 2
                when tm.first_pick is not null then 1 else 0 end) < greatest(v_needed, 1)
  ) then
    perform public.decide_table_internal(p_table);
  end if;
end;
$$;

revoke all on function public.set_picks(uuid, text, text, text) from public, anon;
grant execute on function public.set_picks(uuid, text, text, text) to authenticated;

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
  update public.table_members tm
     set first_pick = null, second_pick = null, third_pick = null, picked_at = null
   where tm.table_id = p_table;
end;
$$;
