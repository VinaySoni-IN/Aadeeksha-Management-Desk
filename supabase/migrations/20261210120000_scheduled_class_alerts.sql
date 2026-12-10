-- Server-side start alerts: a durable, private queue survives closed teacher/student apps.
-- The scheduler is enabled separately after the Vault secrets and edge function are deployed;
-- see docs/scheduled-alerts.md. Existing future meetings are included without alerting past classes.
create table if not exists public.scheduled_class_alert_jobs (
  meeting_id uuid primary key references public.live_meetings(id) on delete cascade,
  scheduled_start timestamptz not null,
  lease_id uuid,
  lease_until timestamptz,
  completed_at timestamptz
);
alter table public.scheduled_class_alert_jobs enable row level security;
revoke all on public.scheduled_class_alert_jobs from public, anon, authenticated;

create or replace function public.queue_scheduled_class_alert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.scheduled_start > now() and new.status <> 'ended' then
    insert into public.scheduled_class_alert_jobs (meeting_id, scheduled_start)
    values (new.id, new.scheduled_start)
    on conflict (meeting_id) do update set scheduled_start = excluded.scheduled_start,
      lease_id = null, lease_until = null, completed_at = null
    where public.scheduled_class_alert_jobs.scheduled_start is distinct from excluded.scheduled_start;
  elsif tg_op = 'UPDATE' and (new.scheduled_start is distinct from old.scheduled_start or new.status = 'ended') then
    delete from public.scheduled_class_alert_jobs where meeting_id = new.id;
  end if;
  return new;
end $$;
revoke all on function public.queue_scheduled_class_alert() from public, anon, authenticated;
drop trigger if exists queue_scheduled_class_alert on public.live_meetings;
create trigger queue_scheduled_class_alert after insert or update on public.live_meetings
for each row execute function public.queue_scheduled_class_alert();

insert into public.scheduled_class_alert_jobs (meeting_id, scheduled_start)
select id, scheduled_start from public.live_meetings where scheduled_start > now() and status <> 'ended'
on conflict (meeting_id) do nothing;

-- Only service_role can claim and finish work. A bounded lease permits recovery from a crashed worker.
create or replace function public.claim_scheduled_class_alerts()
returns table(meeting_id uuid, scheduled_start timestamptz, lease_id uuid)
language sql security definer set search_path = public as $$
  with due as (
    select j.meeting_id from public.scheduled_class_alert_jobs j
    join public.live_meetings m on m.id = j.meeting_id
    where j.completed_at is null and j.scheduled_start <= now()
      and j.scheduled_start = m.scheduled_start and m.status <> 'ended' and m.expires_at > now()
      and (j.lease_until is null or j.lease_until < now())
    order by j.scheduled_start for update of j skip locked limit 25
  )
  update public.scheduled_class_alert_jobs j set lease_id = gen_random_uuid(), lease_until = now() + interval '3 minutes'
  from due where j.meeting_id = due.meeting_id
  returning j.meeting_id, j.scheduled_start, j.lease_id;
$$;
revoke all on function public.claim_scheduled_class_alerts() from public, anon, authenticated;
grant execute on function public.claim_scheduled_class_alerts() to service_role;

create or replace function public.finish_scheduled_class_alert(p_meeting_id uuid, p_lease_id uuid, p_success boolean)
returns void language sql security definer set search_path = public as $$
  update public.scheduled_class_alert_jobs set
    completed_at = case when p_success then now() else null end,
    lease_id = null, lease_until = case when p_success then null else now() + interval '1 minute' end
  where meeting_id = p_meeting_id and lease_id = p_lease_id;
$$;
revoke all on function public.finish_scheduled_class_alert(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.finish_scheduled_class_alert(uuid, uuid, boolean) to service_role;
