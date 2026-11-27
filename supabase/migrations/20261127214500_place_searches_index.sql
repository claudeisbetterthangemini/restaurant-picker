-- The daily search cap counts each person's searches in the last day.
create index if not exists place_searches_user_created on public.place_searches (user_id, created_at);
create index if not exists place_searches_table on public.place_searches (table_id);
