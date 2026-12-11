-- Keep older clients working while new clients atomically avoid identical snapshots.
-- Compare only recoverable content; timestamp, client and snapshot id are metadata.
create or replace function public.save_my_emergency_snapshot_if_changed(p_id uuid, p_doc jsonb)
returns table(snapshot_id uuid, saved_at timestamptz, created boolean)
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  who uuid := auth.uid();
  latest public.emergency_snapshots%rowtype;
  stamp timestamptz;
begin
  if who is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_id is null or jsonb_typeof(p_doc) is distinct from 'object'
    or p_doc->>'teacherId' is distinct from who::text
    or p_doc->>'app' is distinct from 'aadeeksha'
    or p_doc->>'kind' is distinct from 'manual-cloud-backup'
    or jsonb_typeof(p_doc->'state') is distinct from 'object'
    or jsonb_typeof(p_doc->'settings') is distinct from 'object'
    or octet_length(p_doc::text) > 6000000 then
    raise exception 'invalid snapshot' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text, 749612));
  -- An idempotent retry must never create a second slot.
  select * into latest from public.emergency_snapshots s where s.user_id = who and s.snapshot_id = p_id;
  if found then
    return query select latest.snapshot_id, latest.saved_at, false;
    return;
  end if;
  select * into latest from public.emergency_snapshots s where s.user_id = who order by s.saved_at desc, s.slot desc limit 1;
  if found and latest.doc->'state' = p_doc->'state' and latest.doc->'settings' = p_doc->'settings' then
    return query select latest.snapshot_id, latest.saved_at, false;
    return;
  end if;
  -- The original writer uses the same transaction lock; locks are reentrant.
  stamp := public.save_my_emergency_snapshot(p_id, p_doc);
  return query select p_id, stamp, true;
end $$;
revoke all on function public.save_my_emergency_snapshot_if_changed(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_my_emergency_snapshot_if_changed(uuid, jsonb) to authenticated;
