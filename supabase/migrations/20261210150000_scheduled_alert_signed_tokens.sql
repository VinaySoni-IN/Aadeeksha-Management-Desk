-- The scheduler sends a minute-scoped HMAC, never the Vault secret itself. A stolen proof cannot
-- authorize arbitrary pushes and expires after at most two minutes. Only service_role may check it.
create or replace function public.validate_scheduled_alert_secret(p_secret text)
returns boolean language sql security definer set search_path = pg_catalog as $$
  select coalesce(exists (
    select 1 from vault.decrypted_secrets v
    cross join lateral (
      values (floor(extract(epoch from now()) / 60)::bigint),
             (floor(extract(epoch from now()) / 60)::bigint - 1)
    ) as allowed(minute)
    where v.name = 'scheduled_alerts_secret'
      and p_secret = allowed.minute::text || ':' || encode(
        extensions.hmac(allowed.minute::text, v.decrypted_secret, 'sha256'), 'hex')
  ), false);
$$;
revoke all on function public.validate_scheduled_alert_secret(text) from public, anon, authenticated;
grant execute on function public.validate_scheduled_alert_secret(text) to service_role;
