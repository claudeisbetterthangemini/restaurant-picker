-- Stage 5: the admin tools. The monthly tag job (anonymized notes read by
-- Claude, mention counts that carry over, the approval screen), match-quality
-- numbers, and a daily check that keeps the project active and alerts the
-- admin when something fails.

-- Who can open the admin screen. Added by hand (see the README); no client
-- can read or change this table.
create table public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins a where a.user_id = (select auth.uid()));
$$;

-- Tags the admin approved. Everyone reads them; the feedback form adds them
-- to its quick tags.
create table public.custom_tags (
  tag_id text primary key check (tag_id ~ '^[a-z0-9_]{1,40}$'),
  label text not null check (char_length(label) between 2 and 40),
  grp text not null check (grp in ('Food', 'Service', 'Atmosphere', 'Order and pickup', 'Packaging', 'Practical')),
  modes text not null check (modes in ('dine_in', 'takeout', 'both')),
  approved_at timestamptz not null default now()
);
alter table public.custom_tags enable row level security;
create policy "Signed-in people read approved tags" on public.custom_tags
  for select to authenticated using (true);

-- One row per run of the tag job.
create table public.tag_job_runs (
  id bigint generated always as identity primary key,
  trigger text not null check (trigger in ('schedule', 'admin')),
  period date not null,
  status text not null default 'running' check (status in ('running', 'ok', 'failed', 'skipped')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  notes_read int not null default 0,
  matched int not null default 0,
  new_ideas int not null default 0,
  newly_suggested int not null default 0,
  input_tokens int,
  output_tokens int,
  error text check (char_length(error) <= 500)
);
alter table public.tag_job_runs enable row level security;

-- Ideas for new tags. Each stays 'collecting' until 3 different people have
-- mentioned it (counting every month), then it's 'suggested' to the admin.
-- A rejected idea is never suggested again.
create table public.tag_ideas (
  id bigint generated always as identity primary key,
  key text not null unique check (key ~ '^[a-z0-9_]{1,50}$'),
  name text not null check (char_length(name) between 2 and 60),
  grp text not null check (grp in ('Food', 'Service', 'Atmosphere', 'Order and pickup', 'Packaging', 'Practical')),
  modes text not null check (modes in ('dine_in', 'takeout', 'both')),
  why text check (char_length(why) <= 300),
  status text not null default 'collecting' check (status in ('collecting', 'suggested', 'approved', 'rejected')),
  tag_id text references public.custom_tags(tag_id) on delete set null,
  first_run bigint references public.tag_job_runs(id) on delete set null,
  suggested_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.tag_ideas enable row level security;

-- Who mentioned what. Kept on the server only, to count different people;
-- names and accounts are never sent to Claude.
create table public.tag_idea_mentions (
  idea_id bigint not null references public.tag_ideas(id) on delete cascade,
  feedback_id uuid not null references public.meal_feedback(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id bigint references public.tag_job_runs(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (idea_id, feedback_id)
);
create index tag_idea_mentions_user on public.tag_idea_mentions (idea_id, user_id);
alter table public.tag_idea_mentions enable row level security;

-- Which notes the job has read, so each is read once (again if edited).
create table public.tag_notes_read (
  feedback_id uuid primary key references public.meal_feedback(id) on delete cascade,
  note_hash text not null,
  read_at timestamptz not null default now()
);
alter table public.tag_notes_read enable row level security;

-- A note that matched a tag the person didn't tick: they're asked once
-- whether to add it to that meal.
create table public.tag_suggestions (
  feedback_id uuid not null references public.meal_feedback(id) on delete cascade,
  tag_id text not null check (tag_id ~ '^[a-z0-9_]{1,40}$'),
  created_at timestamptz not null default now(),
  answer text check (answer in ('added', 'declined')),
  answered_at timestamptz,
  primary key (feedback_id, tag_id)
);
alter table public.tag_suggestions enable row level security;
create policy "Read own tag suggestions" on public.tag_suggestions
  for select to authenticated using (
    exists (select 1 from public.meal_feedback f where f.id = feedback_id and f.user_id = (select auth.uid()))
  );

-- The daily check's results.
create table public.health_checks (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  trigger text not null check (trigger in ('schedule', 'keepalive', 'admin')),
  ok boolean not null,
  problems jsonb not null default '[]'::jsonb,
  info jsonb not null default '{}'::jsonb,
  alerted_by text
);
create index health_checks_ran on public.health_checks (ran_at desc);
alter table public.health_checks enable row level security;

-- For the people who use the app ------------------------------------------

-- Tags the job thinks fit a meal you rated, from your own note.
create or replace function public.my_tag_suggestions()
returns table (feedback_id uuid, tag_id text, place_name text, mode text)
language sql stable security definer set search_path = '' as $$
  select s.feedback_id, s.tag_id,
         coalesce(pc.name, (select m ->> 'name' from public.tables t, jsonb_array_elements(t.matches) m
                             where t.id = f.table_id and m ->> 'place_id' = f.place_id limit 1)),
         f.mode
  from public.tag_suggestions s
  join public.meal_feedback f on f.id = s.feedback_id
  left join public.place_cache pc on pc.place_id = f.place_id
  where f.user_id = (select auth.uid()) and s.answer is null
    and not (s.tag_id = any (f.tags))
  order by s.created_at desc
  limit 6;
$$;

create or replace function public.answer_tag_suggestion(p_feedback uuid, p_tag text, p_add boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not exists (select 1 from public.meal_feedback f where f.id = p_feedback and f.user_id = v_uid) then
    raise exception 'Not your meal' using errcode = '42501';
  end if;
  update public.tag_suggestions s set answer = case when p_add then 'added' else 'declined' end, answered_at = now()
   where s.feedback_id = p_feedback and s.tag_id = p_tag and s.answer is null;
  if not found then return; end if;
  if p_add then
    update public.meal_feedback f set tags = array_append(f.tags, p_tag)
     where f.id = p_feedback and not (p_tag = any (f.tags)) and cardinality(f.tags) < 40;
  end if;
end;
$$;

-- For the admin --------------------------------------------------------------

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_last public.tag_job_runs;
  v_result jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into v_last from public.tag_job_runs r where r.status <> 'running' order by r.started_at desc limit 1;

  select jsonb_build_object(
    'tags', jsonb_build_object(
      'last_run', case when v_last.id is null then null else jsonb_build_object(
        'id', v_last.id, 'status', v_last.status, 'trigger', v_last.trigger, 'period', v_last.period,
        'finished_at', v_last.finished_at, 'notes_read', v_last.notes_read, 'matched', v_last.matched,
        'new_ideas', v_last.new_ideas, 'newly_suggested', v_last.newly_suggested,
        'input_tokens', v_last.input_tokens, 'output_tokens', v_last.output_tokens, 'error', v_last.error) end,
      'running', exists (select 1 from public.tag_job_runs r where r.status = 'running' and r.started_at > now() - interval '15 minutes'),
      'next_run', (date_trunc('month', now() at time zone 'America/New_York') + interval '1 month')::date,
      'items', coalesce((
        select jsonb_agg(x order by x.sort_at desc, x.id) from (
          select i.id, i.name, i.grp, i.modes, i.why, i.status, i.tag_id,
                 coalesce(cl.label, i.name) as label,
                 (select count(distinct m.user_id) from public.tag_idea_mentions m where m.idea_id = i.id) as people,
                 (select count(distinct m.user_id) from public.tag_idea_mentions m where m.idea_id = i.id and m.run_id = v_last.id) as people_latest,
                 coalesce(i.suggested_at, i.created_at) as sort_at
          from public.tag_ideas i
          left join public.custom_tags cl on cl.tag_id = i.tag_id
          where i.status = 'suggested'
             or (i.status in ('approved', 'rejected') and i.decided_at > now() - interval '45 days')
        ) x), '[]'::jsonb),
      'collecting', (select count(*) from public.tag_ideas i where i.status = 'collecting')
    ),
    'quality', jsonb_build_object(
      'months', coalesce((
        select jsonb_agg(q order by q.month desc) from (
          select to_char(date_trunc('month', f.created_at at time zone 'America/New_York'), 'YYYY-MM') as month,
                 count(*) filter (where f.options_good = 'yes') as yes,
                 count(*) filter (where f.options_good = 'mixed') as mixed,
                 count(*) filter (where f.options_good = 'no') as no,
                 count(distinct f.table_id) as tables
          from public.meal_feedback f join public.tables t on t.id = f.table_id
          where f.options_good is not null and not t.sample
          group by 1 order by 1 desc limit 6
        ) q), '[]'::jsonb),
      'all', (select jsonb_build_object(
                'yes', count(*) filter (where f.options_good = 'yes'),
                'mixed', count(*) filter (where f.options_good = 'mixed'),
                'no', count(*) filter (where f.options_good = 'no'),
                'unanswered', count(*) filter (where f.options_good is null))
              from public.meal_feedback f join public.tables t on t.id = f.table_id where not t.sample),
      'samples_left_out', (select count(*) from public.meal_feedback f join public.tables t on t.id = f.table_id
                           where t.sample and f.options_good is not null)
    ),
    'health', (select jsonb_build_object('ran_at', h.ran_at, 'ok', h.ok, 'problems', h.problems, 'info', h.info,
                                         'alerted_by', h.alerted_by, 'trigger', h.trigger)
               from public.health_checks h order by h.ran_at desc limit 1),
    'last_scheduled_check', (select max(h.ran_at) from public.health_checks h where h.trigger = 'schedule'),
    'last_keepalive', (select max(h.ran_at) from public.health_checks h where h.trigger = 'keepalive')
  ) into v_result;
  return v_result;
end;
$$;

-- Approve (with the name, group and where it shows, as edited), reject, or
-- undo either.
create or replace function public.admin_decide_tag(p_id bigint, p_decision text, p_name text default null,
                                                   p_grp text default null, p_modes text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_idea public.tag_ideas;
  v_name text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40);
  v_base text;
  v_tag text;
  v_n int := 1;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into v_idea from public.tag_ideas i where i.id = p_id for update;
  if v_idea.id is null then raise exception 'That suggestion is gone' using errcode = 'P0002'; end if;

  if p_decision = 'approve' then
    if v_idea.status <> 'suggested' then raise exception 'This one has already been decided' using errcode = 'P0001'; end if;
    if char_length(v_name) < 2 then raise exception 'Give the tag a name' using errcode = '22023'; end if;
    v_base := left(trim(both '_' from regexp_replace(lower(v_name), '[^a-z0-9]+', '_', 'g')), 36);
    if v_base = '' then v_base := 'tag'; end if;
    v_tag := 'x_' || v_base;
    while exists (select 1 from public.custom_tags c where c.tag_id = v_tag) loop
      v_n := v_n + 1;
      v_tag := 'x_' || v_base || '_' || v_n;
    end loop;
    insert into public.custom_tags (tag_id, label, grp, modes)
    values (v_tag, v_name, coalesce(nullif(p_grp, ''), v_idea.grp), coalesce(nullif(p_modes, ''), v_idea.modes));
    update public.tag_ideas set status = 'approved', tag_id = v_tag, decided_at = now(),
                                grp = coalesce(nullif(p_grp, ''), grp), modes = coalesce(nullif(p_modes, ''), modes)
     where id = p_id;
  elsif p_decision = 'reject' then
    if v_idea.status <> 'suggested' then raise exception 'This one has already been decided' using errcode = 'P0001'; end if;
    update public.tag_ideas set status = 'rejected', decided_at = now() where id = p_id;
  elsif p_decision = 'undo' then
    if v_idea.status not in ('approved', 'rejected') then return jsonb_build_object('status', v_idea.status); end if;
    update public.tag_ideas set status = 'suggested', tag_id = null, decided_at = null where id = p_id;
    if v_idea.tag_id is not null then
      -- Take the tag back off any meal that used it in the meantime.
      update public.meal_feedback f set tags = array_remove(f.tags, v_idea.tag_id) where v_idea.tag_id = any (f.tags);
      delete from public.tag_suggestions s where s.tag_id = v_idea.tag_id;
      delete from public.custom_tags c where c.tag_id = v_idea.tag_id;
    end if;
  else
    raise exception 'Unknown decision' using errcode = '22023';
  end if;
  return (select jsonb_build_object('status', i.status, 'tag_id', i.tag_id) from public.tag_ideas i where i.id = p_id);
end;
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.my_tag_suggestions() from public, anon;
revoke all on function public.answer_tag_suggestion(uuid, text, boolean) from public, anon;
revoke all on function public.admin_overview() from public, anon;
revoke all on function public.admin_decide_tag(bigint, text, text, text, text) from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.my_tag_suggestions() to authenticated;
grant execute on function public.answer_tag_suggestion(uuid, text, boolean) to authenticated;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_decide_tag(bigint, text, text, text, text) to authenticated;

-- Server side (the admin-jobs function, using the service role) ------------

create or replace function public.admin_user_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select a.user_id from public.app_admins a;
$$;

create or replace function public.admin_emails()
returns setof text language sql stable security definer set search_path = '' as $$
  select u.email::text from public.app_admins a join auth.users u on u.id = a.user_id where u.email is not null;
$$;

-- Start a run, unless one is already going.
create or replace function public.tag_job_start(p_trigger text, p_period date)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('tag_job'));
  -- A run that never finished is given up after 15 minutes.
  update public.tag_job_runs set status = 'failed', finished_at = now(), error = 'Stopped before finishing'
   where status = 'running' and started_at < now() - interval '15 minutes';
  if exists (select 1 from public.tag_job_runs r where r.status = 'running') then return null; end if;
  insert into public.tag_job_runs (trigger, period) values (p_trigger, p_period) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.tag_job_finish(p_run bigint, p_status text, p_error text default null,
                                                 p_input_tokens int default null, p_output_tokens int default null)
returns void language sql security definer set search_path = '' as $$
  update public.tag_job_runs
     set status = p_status, error = left(p_error, 500), finished_at = now(),
         input_tokens = coalesce(p_input_tokens, input_tokens), output_tokens = coalesce(p_output_tokens, output_tokens)
   where id = p_run;
$$;

-- What the job reads: notes not read yet (or edited since), and what it
-- matches them against. No account ids or place names leave the database;
-- feedback ids stay inside the function.
create or replace function public.tag_job_input(p_limit int default 300)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('feedback_id', f.id, 'mode', f.mode, 'note', f.note, 'tags', f.tags))
      from (
        select f.* from public.meal_feedback f
        left join public.tag_notes_read r on r.feedback_id = f.id
        where f.note is not null and char_length(trim(f.note)) >= 3
          and (r.feedback_id is null or r.note_hash <> md5(f.note))
        order by f.updated_at
        limit greatest(1, least(p_limit, 500))
      ) f), '[]'::jsonb),
    'names', coalesce((
      select jsonb_agg(distinct n) from (
        select trim(p.display_name) as n from public.profiles p where p.display_name is not null
        union
        select trim(tm.display_name) from public.table_members tm
      ) x where char_length(n) >= 2), '[]'::jsonb),
    'custom', coalesce((select jsonb_agg(jsonb_build_object('tag_id', c.tag_id, 'label', c.label, 'grp', c.grp, 'modes', c.modes))
                        from public.custom_tags c), '[]'::jsonb),
    'ideas', coalesce((select jsonb_agg(jsonb_build_object('key', i.key, 'name', i.name, 'status', i.status))
                       from public.tag_ideas i where i.status in ('collecting', 'suggested', 'rejected')), '[]'::jsonb)
  );
$$;

-- Save what Claude found. p_results:
--   {"ideas": [{"key","name","grp","modes","why"}],
--    "notes": [{"feedback_id", "existing": [tag ids], "ideas": [keys]}],
--    "read":  [feedback ids]}
create or replace function public.tag_job_apply(p_run bigint, p_results jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_before int;
  v_new int;
  v_matched int;
  v_suggested int;
  v_read int;
begin
  select count(*) into v_before from public.tag_ideas;

  insert into public.tag_ideas (key, name, grp, modes, why, first_run)
  select distinct on (i ->> 'key') i ->> 'key', left(i ->> 'name', 60), i ->> 'grp', i ->> 'modes', left(i ->> 'why', 300), p_run
  from jsonb_array_elements(coalesce(p_results -> 'ideas', '[]'::jsonb)) i
  where i ->> 'key' ~ '^[a-z0-9_]{1,50}$' and char_length(i ->> 'name') >= 2
    and i ->> 'grp' in ('Food', 'Service', 'Atmosphere', 'Order and pickup', 'Packaging', 'Practical')
    and i ->> 'modes' in ('dine_in', 'takeout', 'both')
  on conflict (key) do update set why = coalesce(excluded.why, public.tag_ideas.why)
    where public.tag_ideas.status = 'collecting';
  select count(*) - v_before into v_new from public.tag_ideas;

  insert into public.tag_idea_mentions (idea_id, feedback_id, user_id, run_id)
  select i.id, f.id, f.user_id, p_run
  from jsonb_array_elements(coalesce(p_results -> 'notes', '[]'::jsonb)) n
  cross join lateral jsonb_array_elements_text(coalesce(n -> 'ideas', '[]'::jsonb)) k
  join public.meal_feedback f on f.id = (n ->> 'feedback_id')::uuid
  join public.tag_ideas i on i.key = k
  where i.status in ('collecting', 'suggested')
  on conflict (idea_id, feedback_id) do nothing;

  insert into public.tag_suggestions (feedback_id, tag_id)
  select distinct f.id, t
  from jsonb_array_elements(coalesce(p_results -> 'notes', '[]'::jsonb)) n
  cross join lateral jsonb_array_elements_text(coalesce(n -> 'existing', '[]'::jsonb)) t
  join public.meal_feedback f on f.id = (n ->> 'feedback_id')::uuid
  where t ~ '^[a-z0-9_]{1,40}$' and not (t = any (f.tags))
  on conflict (feedback_id, tag_id) do nothing;
  get diagnostics v_matched = row_count;

  insert into public.tag_notes_read (feedback_id, note_hash, read_at)
  select f.id, md5(f.note), now()
  from jsonb_array_elements_text(coalesce(p_results -> 'read', '[]'::jsonb)) r
  join public.meal_feedback f on f.id = r::uuid
  where f.note is not null
  on conflict (feedback_id) do update set note_hash = excluded.note_hash, read_at = excluded.read_at;
  get diagnostics v_read = row_count;

  -- Three different people, counting every month so far.
  update public.tag_ideas i set status = 'suggested', suggested_at = now()
   where i.status = 'collecting'
     and (select count(distinct m.user_id) from public.tag_idea_mentions m where m.idea_id = i.id) >= 3;
  get diagnostics v_suggested = row_count;

  update public.tag_job_runs set notes_read = v_read, matched = v_matched, new_ideas = greatest(v_new, 0),
                                 newly_suggested = v_suggested
   where id = p_run;
  return jsonb_build_object('notes_read', v_read, 'matched', v_matched, 'new_ideas', greatest(v_new, 0),
                            'newly_suggested', v_suggested);
end;
$$;

-- Everything the daily check looks at, in one read.
create or replace function public.health_snapshot()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'cron_failures', coalesce((
      select jsonb_agg(jsonb_build_object('job', x.jobname, 'count', x.n, 'message', x.msg))
      from (
        select j.jobname, count(*) as n,
               left((array_agg(d.return_message order by d.start_time desc))[1], 200) as msg
        from cron.job_run_details d join cron.job j on j.jobid = d.jobid
        where d.status = 'failed' and d.start_time > now() - interval '25 hours'
        group by j.jobname
      ) x), '[]'::jsonb),
    'reminder_job_last_ok', (select max(d.end_time) from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                             where j.jobname = 'meal-reminders' and d.status = 'succeeded'),
    'stuck_reminders', (select count(*) from public.meal_reminders r
                        where r.sent_at is null and r.remind_at < now() - interval '1 hour'
                          and r.remind_at > now() - interval '12 hours'),
    'search_failures', (select count(*) from public.tables t
                        where t.updated_at > now() - interval '25 hours'
                          and t.search_error = 'The restaurant search failed. Try again in a minute.'),
    'search_limit_hits', (select count(*) from public.tables t
                          where t.updated_at > now() - interval '25 hours'
                            and t.search_error like 'Restaurant search has hit today''s limit%'),
    'db_bytes', pg_database_size(current_database()),
    'tag_runs_this_month', coalesce((
      select jsonb_agg(jsonb_build_object('status', r.status, 'error', r.error, 'trigger', r.trigger) order by r.started_at desc)
      from public.tag_job_runs r
      where r.trigger = 'schedule'
        and r.started_at >= date_trunc('month', now() at time zone 'America/New_York') at time zone 'America/New_York'), '[]'::jsonb),
    'last_alert', (select jsonb_build_object('ran_at', h.ran_at, 'problems', h.problems)
                   from public.health_checks h where h.alerted_by is not null order by h.ran_at desc limit 1),
    'last_check', (select h.ran_at from public.health_checks h order by h.ran_at desc limit 1)
  );
$$;

-- The scheduled jobs prove themselves with a secret kept in Vault.
create or replace function public.check_admin_jobs_secret(p_secret text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets s
                 where s.name = 'admin_jobs_cron_secret' and s.decrypted_secret = p_secret);
$$;

revoke all on function public.admin_user_ids() from public, anon, authenticated;
revoke all on function public.admin_emails() from public, anon, authenticated;
revoke all on function public.tag_job_start(text, date) from public, anon, authenticated;
revoke all on function public.tag_job_finish(bigint, text, text, int, int) from public, anon, authenticated;
revoke all on function public.tag_job_input(int) from public, anon, authenticated;
revoke all on function public.tag_job_apply(bigint, jsonb) from public, anon, authenticated;
revoke all on function public.health_snapshot() from public, anon, authenticated;
revoke all on function public.check_admin_jobs_secret(text) from public, anon, authenticated;
grant execute on function public.admin_user_ids() to service_role;
grant execute on function public.admin_emails() to service_role;
grant execute on function public.tag_job_start(text, date) to service_role;
grant execute on function public.tag_job_finish(bigint, text, text, int, int) to service_role;
grant execute on function public.tag_job_input(int) to service_role;
grant execute on function public.tag_job_apply(bigint, jsonb) to service_role;
grant execute on function public.health_snapshot() to service_role;
grant execute on function public.check_admin_jobs_secret(text) to service_role;

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'admin_jobs_cron_secret',
                           'Lets the scheduled jobs call the admin-jobs function')
where not exists (select 1 from vault.secrets where name = 'admin_jobs_cron_secret');

-- Every day at 8:05 in the morning (New York, 13:05 UTC): the daily check.
select cron.schedule(
  'daily-check',
  '5 13 * * *',
  $job$
    select net.http_post(
      url := 'https://pjerdqcfsdlsftuuoves.supabase.co/functions/v1/admin-jobs',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-admin-jobs-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'admin_jobs_cron_secret')
      ),
      body := '{"action":"check"}'::jsonb,
      timeout_milliseconds := 30000
    );
  $job$
);

-- The 1st of each month at 9:00 in the morning (New York, 14:00 UTC): the
-- tag job reads last month's notes.
select cron.schedule(
  'monthly-tag-job',
  '0 14 1 * *',
  $job$
    select net.http_post(
      url := 'https://pjerdqcfsdlsftuuoves.supabase.co/functions/v1/admin-jobs',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-admin-jobs-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'admin_jobs_cron_secret')
      ),
      body := '{"action":"tags"}'::jsonb,
      timeout_milliseconds := 120000
    );
  $job$
);

-- Old check results aren't needed for long.
select cron.schedule(
  'health-checks-housekeeping',
  '37 8 * * *',
  $job$ delete from public.health_checks where ran_at < now() - interval '90 days'; $job$
);
