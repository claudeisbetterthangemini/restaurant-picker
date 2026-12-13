-- Each person can tick "Never ask me again" on the prompt that asks them to
-- turn on notifications. Until they do, the app asks every time it opens and
-- every time one of their tables chooses a restaurant. Turning notifications
-- on from Preferences clears it again.
alter table public.profiles
  add column if not exists never_notify boolean not null default false,
  add column if not exists never_notify_at timestamptz;
