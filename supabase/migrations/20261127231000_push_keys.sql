-- Web push (VAPID) keys, kept in Vault. The send-reminders function makes
-- them once; the app reads only the public key.

create or replace function public.push_public_key()
returns text language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'vapid_public_key' limit 1;
$$;

create or replace function public.get_vapid_keys()
returns table(public_key text, private_key text) language sql stable security definer set search_path = '' as $$
  select (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'vapid_public_key' limit 1),
         (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'vapid_private_key' limit 1);
$$;

create or replace function public.store_vapid_keys(p_public text, p_private text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('vapid_keys'));
  if exists (select 1 from vault.secrets where name in ('vapid_public_key', 'vapid_private_key')) then
    return false;
  end if;
  perform vault.create_secret(p_public, 'vapid_public_key', 'Web push public key (safe to share)');
  perform vault.create_secret(p_private, 'vapid_private_key', 'Web push private key');
  return true;
end;
$$;

revoke all on function public.push_public_key() from public, anon;
revoke all on function public.get_vapid_keys() from public, anon, authenticated;
revoke all on function public.store_vapid_keys(text, text) from public, anon, authenticated;
grant execute on function public.push_public_key() to authenticated, service_role;
grant execute on function public.get_vapid_keys() to service_role;
grant execute on function public.store_vapid_keys(text, text) to service_role;
