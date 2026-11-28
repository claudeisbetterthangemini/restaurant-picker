-- Your meals: a list of the meals you've been part of, and a way to delete
-- one from your history. Deleting takes away your rating of it and your
-- place at that table. The table itself goes once nobody is left at it.

create or replace function public.my_meals()
returns table (table_id uuid, place_name text, mode text, decided_at timestamptz, rated boolean)
language sql stable security definer set search_path = '' as $$
  select t.id,
         (select m ->> 'name' from jsonb_array_elements(t.matches) m where m ->> 'place_id' = t.chosen_place_id limit 1),
         t.mode, t.decided_at,
         exists (select 1 from public.meal_feedback f where f.table_id = t.id and f.user_id = tm.user_id)
  from public.tables t join public.table_members tm on tm.table_id = t.id
  where tm.user_id = (select auth.uid())
    and t.status = 'decided' and t.chosen_place_id is not null
  order by t.decided_at desc
  limit 200;
$$;

create or replace function public.delete_my_meal(p_table uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.table_members tm join public.tables t on t.id = tm.table_id
    where tm.table_id = p_table and tm.user_id = v_user and t.status = 'decided'
  ) then
    raise exception 'That meal isn''t in your history' using errcode = '22023';
  end if;

  delete from public.meal_feedback f where f.table_id = p_table and f.user_id = v_user;
  delete from public.meal_reminders r where r.table_id = p_table and r.user_id = v_user;
  delete from public.table_members tm where tm.table_id = p_table and tm.user_id = v_user;
  delete from public.tables t
   where t.id = p_table and not exists (select 1 from public.table_members tm where tm.table_id = p_table);
end;
$$;

revoke all on function public.my_meals() from public, anon;
revoke all on function public.delete_my_meal(uuid) from public, anon;
grant execute on function public.my_meals() to authenticated;
grant execute on function public.delete_my_meal(uuid) to authenticated;
