-- Six independent emergency snapshots per teacher; manual cloud_backups is unchanged.
-- Apply before deploying the client. Rows are removed automatically with the auth account.
create table if not exists public.emergency_snapshots (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot smallint not null check (slot between 1 and 6),
  snapshot_id uuid not null,
  saved_at timestamptz not null default clock_timestamp(),
  doc jsonb not null check (jsonb_typeof(doc) = 'object' and octet_length(doc::text) <= 6000000),
  primary key (user_id, slot),
  unique (user_id, snapshot_id)
);
alter table public.emergency_snapshots enable row level security;
revoke all on public.emergency_snapshots from public, anon, authenticated;

-- Explicit auth.uid() scoping and a per-account transaction lock prevent cross-account access
-- and concurrent launches from exceeding the six-slot ring. No user id is accepted from clients.
create or replace function public.save_my_emergency_snapshot(p_id uuid, p_doc jsonb)
returns timestamptz language plpgsql security definer set search_path = pg_catalog, public as $$
declare who uuid := auth.uid(); chosen smallint; stamp timestamptz;
begin
  if who is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_id is null or jsonb_typeof(p_doc) is distinct from 'object'
    or p_doc->>'teacherId' is distinct from who::text
    or p_doc->>'app' is distinct from 'aadeeksha'
    or p_doc->>'kind' is distinct from 'manual-cloud-backup'
    or octet_length(p_doc::text) > 6000000 then
    raise exception 'invalid snapshot' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text, 749612));
  select saved_at into stamp from public.emergency_snapshots where user_id = who and snapshot_id = p_id;
  if found then return stamp; end if;
  select g.n::smallint into chosen from generate_series(1, 6) g(n)
    where not exists (select 1 from public.emergency_snapshots s where s.user_id = who and s.slot = g.n)
    order by g.n limit 1;
  if chosen is null then
    select slot into chosen from public.emergency_snapshots where user_id = who order by saved_at, slot limit 1;
  end if;
  stamp := clock_timestamp();
  insert into public.emergency_snapshots (user_id, slot, snapshot_id, saved_at, doc)
    values (who, chosen, p_id, stamp, p_doc)
    on conflict (user_id, slot) do update set snapshot_id = excluded.snapshot_id, saved_at = excluded.saved_at, doc = excluded.doc;
  return stamp;
end $$;

create or replace function public.list_my_emergency_snapshots()
returns table(snapshot_id uuid, saved_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public as $$
  select s.snapshot_id, s.saved_at from public.emergency_snapshots s
    where auth.uid() is not null and s.user_id = auth.uid() order by s.saved_at desc, s.slot desc
$$;
create or replace function public.read_my_emergency_snapshot(p_id uuid)
returns table(doc jsonb, saved_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public as $$
  select s.doc, s.saved_at from public.emergency_snapshots s
    where auth.uid() is not null and s.user_id = auth.uid() and s.snapshot_id = p_id
$$;
revoke all on function public.save_my_emergency_snapshot(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.list_my_emergency_snapshots() from public, anon, authenticated;
revoke all on function public.read_my_emergency_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.read_my_emergency_snapshot(uuid) to authenticated;
grant execute on function public.save_my_emergency_snapshot(uuid, jsonb) to authenticated;
grant execute on function public.list_my_emergency_snapshots() to authenticated;
