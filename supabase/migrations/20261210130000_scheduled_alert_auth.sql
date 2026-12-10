-- A random scheduler-only credential remains in Vault. Only the Edge Function's service role can
-- ask this function to validate a supplied token; the token itself is never returned by the RPC.
create or replace function public.validate_scheduled_alert_secret(p_secret text)
returns boolean language sql security definer set search_path = pg_catalog as $$
  select coalesce(
    length(p_secret) between 32 and 256 and exists (
      select 1 from vault.decrypted_secrets v
      where v.name = 'scheduled_alerts_secret'
        and extensions.digest(v.decrypted_secret, 'sha256') = extensions.digest(p_secret, 'sha256')
    ), false
  );
$$;
revoke all on function public.validate_scheduled_alert_secret(text) from public, anon, authenticated;
grant execute on function public.validate_scheduled_alert_secret(text) to service_role;
