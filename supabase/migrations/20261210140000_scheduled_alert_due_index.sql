-- Keep the once-a-minute due-work check cheap as the number of classes grows.
create index if not exists scheduled_class_alert_due_idx
  on public.scheduled_class_alert_jobs (scheduled_start) where completed_at is null;
