# Scheduled class alerts

The teacher app announces new or rescheduled classes immediately. A private database queue and a
minute-by-minute server scheduler also announce when a scheduled class starts, even when all apps
are closed. Only active linked phones of that teacher and batch are eligible. Go-live-now remains an
immediate teacher-triggered alert and is not queued a second time. Re-scheduling moves the job;
deleted, cancelled and expired classes are not sent. The scheduler checks every minute, so starts can
be up to a minute late (longer during an outage). Push-service acceptance is not proof of delivery.

## Production setup (required; merging the frontend alone does not activate start reminders)

1. Apply `20261210120000_scheduled_class_alerts.sql`, `20261210130000_scheduled_alert_auth.sql`,
   `20261210140000_scheduled_alert_due_index.sql` and
   `20261210150000_scheduled_alert_signed_tokens.sql`. These queue future classes and limit queue and
   secret-validation RPC access to the service role; no student RLS policies are loosened.
2. Deploy `notify-students` with JWT verification **off**. It validates teacher tokens itself and the
   scheduler path checks its own secret via a service-role-only RPC. Preserve the VAPID key pair.
3. Enable `pg_cron` and `pg_net`, and create the `scheduled_alerts_secret` (a random 32-byte value,
   hex encoded) and `scheduled_alerts_url` (the full HTTPS function URL) in Supabase Vault. Generate
   the secret inside the database; never print it, commit it or use the service-role key instead.
   Never rotate it inadvertently while re-running setup. The secret is read only inside the database
   by the scheduler and the service-role-only validation RPC; it is not a frontend or Edge Function setting.
4. Check that no job named `scheduled-class-alerts` already exists, then run
   `supabase/scheduled_alerts_cron.sql` as a database administrator.

The scheduler checks for due work each minute but invokes the Edge Function only when work is due.
It prunes this job's run history after three days and expired queue rows after seven days to limit
storage usage. `pg_net` temporarily holds a signed minute-scoped proof (not the Vault secret) in
its request queue; a proof expires after at most two minutes and can only request processing already-due jobs.

Do not schedule a second job with the same purpose. Confirm the scheduler and pg_net response logs
without exposing secrets, then run an end-to-end test with a consenting student phone and a future
class. The worker claims at most 25 jobs per invocation with a three-minute lease and retries complete
failures while the class is live. If some phones accepted a push and others fail, it avoids resending
to everyone; those failures require investigation. A crash after push acceptance but before completion
may cause a repeat; the fixed per-class notification tag helps replace duplicates. No notification is
sent after a class expires, and push TTL is limited to the remaining class lifetime.
