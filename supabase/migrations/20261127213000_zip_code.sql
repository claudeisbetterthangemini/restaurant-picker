-- The app says "ZIP code" and takes US 5-digit ZIPs only.
alter table public.tables rename column postcode to zip_code;
alter table public.tables drop constraint if exists tables_postcode_check;
alter table public.tables add constraint tables_zip_code_check check (zip_code ~ '^[0-9]{5}$');

drop function public.set_table_setup(uuid, text, text);

create or replace function public.set_table_setup(p_table uuid, p_zip_code text, p_mode text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_zip text := nullif(trim(coalesce(p_zip_code, '')), '');
begin
  if p_mode not in ('dine_in', 'takeout') then raise exception 'Unknown mode' using errcode = '22023'; end if;
  if v_zip is not null and v_zip !~ '^[0-9]{5}$' then
    raise exception 'Enter a 5-digit ZIP code' using errcode = '22023';
  end if;
  update public.tables t
     set zip_code = v_zip, mode = p_mode
   where t.id = p_table and t.host_id = (select auth.uid()) and t.status = 'gathering';
  if not found then raise exception 'Only the host can change this before the search' using errcode = '42501'; end if;
end;
$$;

revoke all on function public.set_table_setup(uuid, text, text) from public, anon;
grant execute on function public.set_table_setup(uuid, text, text) to authenticated;
