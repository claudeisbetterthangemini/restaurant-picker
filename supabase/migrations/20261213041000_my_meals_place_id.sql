-- Your meals: also return the chosen place's id, so the app can look up the
-- name of a meal older than 30 days (when the stored details have been
-- trimmed back to ids, as Google's terms ask).
drop function if exists public.my_meals();
create function public.my_meals()
returns table (table_id uuid, place_name text, mode text, decided_at timestamptz, rated boolean, place_id text)
language sql stable security definer set search_path = '' as $$
  select t.id,
         (select m ->> 'name' from jsonb_array_elements(t.matches) m where m ->> 'place_id' = t.chosen_place_id limit 1),
         t.mode, t.decided_at,
         exists (select 1 from public.meal_feedback f where f.table_id = t.id and f.user_id = tm.user_id),
         t.chosen_place_id
  from public.tables t join public.table_members tm on tm.table_id = t.id
  where tm.user_id = (select auth.uid())
    and t.status = 'decided' and t.chosen_place_id is not null
  order by t.decided_at desc
  limit 200;
$$;
revoke all on function public.my_meals() from public, anon;
grant execute on function public.my_meals() to authenticated;
