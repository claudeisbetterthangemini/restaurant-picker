-- A record of every time a phone leaves the notification list, so a missing
-- phone can be traced later. "by" says who did it: authenticated means the
-- app on a phone (signing out, or another account on the same phone),
-- service_role means a server job after the push service said the phone is gone.

create table public.push_subscription_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  event text not null check (event in ('removed', 'moved')),
  user_id uuid,
  to_user_id uuid,
  endpoint_host text,
  by text
);
create index push_subscription_log_user on public.push_subscription_log (user_id, at desc);
alter table public.push_subscription_log enable row level security;
-- No policies: only the service role (and the SQL editor) can read it.

create or replace function public.log_push_subscription_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.push_subscription_log (event, user_id, to_user_id, endpoint_host, by)
  values (
    case when tg_op = 'DELETE' then 'removed' else 'moved' end,
    old.user_id,
    case when tg_op = 'UPDATE' then new.user_id end,
    substring(old.endpoint from '^https://([^/]+)'),
    coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
             (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
             current_user::text)
  );
  delete from public.push_subscription_log l where l.at < now() - interval '180 days';
  return null;
end;
$$;

create trigger push_subscriptions_removed
  after delete on public.push_subscriptions
  for each row execute function public.log_push_subscription_change();

create trigger push_subscriptions_moved
  after update of user_id on public.push_subscriptions
  for each row when (old.user_id is distinct from new.user_id)
  execute function public.log_push_subscription_change();

revoke all on function public.log_push_subscription_change() from public, anon, authenticated;
