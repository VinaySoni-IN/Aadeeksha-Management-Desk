# Scheduled class alerts

The teacher app announces new or rescheduled classes immediately. A private database queue and a
minute-by-minute server scheduler also announce when a scheduled class starts, even when all apps
are closed. Only active linked phones of that teacher and batch are eligible. Go-live-now remains an
immediate teacher-triggered alert and is not queued a second time. Re-scheduling moves the job;
deleted, cancelled and expired classes are not sent. The scheduler checks every minute, so starts can
be up to a minute late (longer during an outage). Push-service acceptance is not proof of delivery.

## Production setup (required; merging the frontend alone does not activate start reminders)

1. Apply `20261210120000_scheduled_class_alerts.sql` to the correct Supabase project. It queues future
   existing meetings and creates service-role-only claim/finish RPCs; no RLS policies are loosened.
2. Deploy the updated `notify-students` edge function with JWT verification **off**. It validates
   teacher tokens itself, and the scheduler path requires a separate long random secret. Keep the
   existing VAPID key pair: replacing it would invalidate existing phone subscriptions.
3. Set `SCHEDULED_ALERTS_SECRET` on the edge function to a freshly generated random secret. Store the
   same secret in Supabase Vault as `scheduled_alerts_secret`, and the full HTTPS function URL in Vault
   as `scheduled_alerts_url`. Never commit or print the secret, or use the service-role key for this.
4. Enable `pg_cron` and `pg_net` on the project, then run the following as a database administrator:

```sql
select cron.schedule('scheduled-class-alerts', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'scheduled_alerts_url' limit 1),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-scheduler-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'scheduled_alerts_secret' limit 1)),
    body := '{"kind":"dispatch-due"}'::jsonb
  );
$job$);
```

Do not schedule a second job with the same purpose. Confirm the scheduler and pg_net response logs
without exposing secrets, then run an end-to-end test with a consenting student phone and a future
class. The worker claims at most 25 jobs per invocation with a three-minute lease and retries complete
failures while the class is live. If some phones accepted a push and others fail, it avoids resending
to everyone; those failures require investigation. A crash after push acceptance but before completion
may cause a repeat; the fixed per-class notification tag helps replace duplicates. No notification is
sent after a class expires, and push TTL is limited to the remaining class lifetime.
