-- Run as a database administrator after creating the two Vault secrets and deploying the function.
-- Repeat only after checking for an existing job of the same name; schedule() may update that job.
-- The database checks every minute, but the Edge Function is called only if a job is due and unleased.
select cron.schedule('scheduled-class-alerts', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'scheduled_alerts_url' limit 1),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-scheduler-secret',
      (select floor(extract(epoch from now()) / 60)::bigint::text || ':' ||
        encode(extensions.hmac(floor(extract(epoch from now()) / 60)::bigint::text,
          decrypted_secret, 'sha256'), 'hex')
       from vault.decrypted_secrets where name = 'scheduled_alerts_secret' limit 1)),
    body := '{"kind":"dispatch-due"}'::jsonb,
    timeout_milliseconds := 120000
  ) where exists (
    select 1 from public.scheduled_class_alert_jobs j
    join public.live_meetings m on m.id = j.meeting_id
    where j.completed_at is null and j.scheduled_start <= now()
      and j.scheduled_start = m.scheduled_start and m.status <> 'ended' and m.expires_at > now()
      and (j.lease_until is null or j.lease_until < now())
  );
  delete from public.scheduled_class_alert_jobs j using public.live_meetings m
    where m.id = j.meeting_id and m.expires_at < now() - interval '7 days';
  delete from cron.job_run_details
    where jobid = (select jobid from cron.job where jobname = 'scheduled-class-alerts' limit 1)
      and end_time < now() - interval '3 days';
$job$);
