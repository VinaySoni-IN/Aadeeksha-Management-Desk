-- Second security hardening pass (vibe-security audit, December 2026).
--
-- Replay-safe, and it never touches teacher or student content: it replaces functions, tightens
-- grants, adds one column and adds one private counter table. The app and portal versions that were
-- live before this migration keep working against it.

begin;

/* -----------------------------------------------------------------------------------------------
   1. Push endpoints: only real browser push services.
      The endpoint is an address our server later POSTs to. It used to accept any https:// URL, so
      anyone who signed up could make the edge function call a host of their choosing (SSRF).
      The edge function applies the same list again before every request.
   ----------------------------------------------------------------------------------------------- */
create or replace function public.push_endpoint_allowed(p_endpoint text)
returns boolean
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  /* The host must be followed directly by "/", so "https://fcm.googleapis.com@evil.test/" and
     "https://fcm.googleapis.com.evil.test/" do not pass. */
  select coalesce(char_length(p_endpoint) <= 1000 and p_endpoint ~ (
    '^https://('
    || 'fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com'
    || '|([a-z0-9-]+\.)*push\.services\.mozilla\.com'
    || '|([a-z0-9-]+\.)*push\.apple\.com'
    || '|([a-z0-9-]+\.)*notify\.windows\.com'
    || ')/[^[:space:]]+$'), false)
$$;
revoke all on function public.push_endpoint_allowed(text) from public, anon, authenticated;
grant execute on function public.push_endpoint_allowed(text) to service_role;

create or replace function public.save_push_subscription(
  p_device_token text,
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s public.students;
  v_id uuid;
  v_count integer;
begin
  if p_device_token is null or char_length(btrim(p_device_token)) < 20 then
    return jsonb_build_object('error', 'This device is not linked yet. Open your magic link again.');
  end if;

  select * into s from public.push_student_for_device(btrim(p_device_token));
  if s.id is null then
    return jsonb_build_object('error', 'This device is no longer linked. Ask your teacher for a new magic link.');
  end if;

  if not public.push_endpoint_allowed(p_endpoint) then
    return jsonb_build_object('error', 'That browser did not hand back a usable subscription.');
  end if;
  if p_p256dh is null or char_length(p_p256dh) not between 40 and 200
     or p_auth is null or char_length(p_auth) not between 8 and 100 then
    return jsonb_build_object('error', 'That browser did not hand back a usable subscription.');
  end if;

  -- One phone can hold a couple of browsers; more than that is abuse, not a student.
  delete from public.student_push_subs
   where student_id = s.id
     and endpoint not in (
       select endpoint from public.student_push_subs
        where student_id = s.id
        order by created_at desc
        limit 4
     );

  /* A phone re-linked to another student keeps its endpoint AND its keys, so matching keys prove it is
     the same browser. Knowing somebody's endpoint alone no longer lets a caller take it over. */
  insert into public.student_push_subs as t
    (student_id, teacher_id, batch_name, device_token, endpoint, p256dh, auth, user_agent)
  values
    (s.id, s.teacher_id, s.batch_name, btrim(p_device_token), p_endpoint, p_p256dh, p_auth,
     left(coalesce(p_user_agent, ''), 200))
  on conflict (endpoint) do update
    set student_id = excluded.student_id,
        teacher_id = excluded.teacher_id,
        batch_name = excluded.batch_name,
        device_token = excluded.device_token,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent
    where t.student_id = excluded.student_id
       or (t.p256dh = excluded.p256dh and t.auth = excluded.auth)
  returning t.id into v_id;

  if v_id is null then
    return jsonb_build_object('error', 'That browser did not hand back a usable subscription.');
  end if;

  select count(*) into v_count from public.student_push_subs where student_id = s.id;
  return jsonb_build_object('ok', true, 'batch_name', s.batch_name, 'subscriptions', v_count);
end $$;
revoke all on function public.save_push_subscription(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_push_subscription(text, text, text, text, text) to anon, authenticated;

/* -----------------------------------------------------------------------------------------------
   2. Announcement throttle. The counter lives in a table no client role can touch; only the edge
      function (service role) can claim a slot.
   ----------------------------------------------------------------------------------------------- */
create table if not exists public.push_announcements (
  id bigint generated always as identity primary key,
  teacher_id uuid not null references auth.users (id) on delete cascade,
  reference_id text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_announcements_teacher_idx
  on public.push_announcements (teacher_id, created_at desc);
alter table public.push_announcements enable row level security;
revoke all on public.push_announcements from public, anon, authenticated;

create or replace function public.claim_push_announcement(p_teacher_id uuid, p_reference_id text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_same integer;
begin
  if p_teacher_id is null then return false; end if;
  -- One claim at a time per teacher, so parallel requests cannot all read the same count.
  perform pg_advisory_xact_lock(hashtextextended('push:' || p_teacher_id::text, 0));
  delete from public.push_announcements
   where teacher_id = p_teacher_id and created_at < now() - interval '10 minutes';
  select count(*), count(*) filter (where reference_id = left(p_reference_id, 80))
    into v_total, v_same
    from public.push_announcements
   where teacher_id = p_teacher_id;
  if v_total >= 30 or v_same >= 3 then return false; end if;
  insert into public.push_announcements (teacher_id, reference_id)
  values (p_teacher_id, left(coalesce(p_reference_id, ''), 80));
  return true;
end $$;
revoke all on function public.claim_push_announcement(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_push_announcement(uuid, text) to service_role;

/* -----------------------------------------------------------------------------------------------
   3. Account deletion that really deletes.
      The old body referenced student_hub_students (dropped in 20261125180000) and deleted from
      storage.objects, which Supabase refuses in SQL. Either one aborted the whole call, so "Delete
      account" left every row behind. Files are removed by the app through the Storage API first.
   ----------------------------------------------------------------------------------------------- */
create or replace function public.delete_me()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  who uuid := auth.uid();
begin
  if who is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  -- students cascades to magic_links, student_activity_logs and student_push_subs.
  delete from public.students where teacher_id = who;
  delete from public.student_notes where teacher_id = who;
  delete from public.live_meetings where teacher_id = who;
  delete from public.folders where teacher_id = who;
  delete from public.emergency_snapshots where user_id = who;
  delete from public.cloud_backups where user_id = who;
  delete from public.sync_log where user_id = who;
  delete from public.app_state where user_id = who;
  delete from public.profiles where id = who;
  delete from auth.users where id = who;
end $$;
revoke all on function public.delete_me() from public, anon, authenticated;
grant execute on function public.delete_me() to authenticated;

/* -----------------------------------------------------------------------------------------------
   4. Magic links expire after 7 days if nobody opens them. An unused link in an old chat used to stay
      valid for ever. Existing rows count from the moment they were created.
   ----------------------------------------------------------------------------------------------- */
alter table public.magic_links add column if not exists expires_at timestamptz;
update public.magic_links set expires_at = created_at + interval '7 days' where expires_at is null;
alter table public.magic_links alter column expires_at set default now() + interval '7 days';
alter table public.magic_links alter column expires_at set not null;

create or replace function public.redeem_magic_link(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_link public.magic_links;
  v_student public.students;
  v_device text;
  v_teacher text;
begin
  if p_token is null or length(btrim(p_token)) < 16 then
    return jsonb_build_object('error', 'Invalid or already used magic link');
  end if;

  update public.magic_links
     set is_used = true, used_at = now()
   where token = btrim(p_token) and not is_used and expires_at > now()
  returning * into v_link;

  if v_link.id is null then
    return jsonb_build_object('error', 'Invalid or already used magic link');
  end if;

  v_device := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  update public.students s
     set device_token = v_device, is_activated = true, last_seen_at = now()
   where s.id = v_link.student_id
  returning * into v_student;

  if v_student.id is null then
    return jsonb_build_object('error', 'Invalid or already used magic link');
  end if;

  select coalesce(nullif(btrim(p.name), ''), 'Your teacher')
    into v_teacher
    from public.profiles p
   where p.id = v_student.teacher_id;

  return jsonb_build_object(
    'student_id', v_student.id,
    'device_token', v_device,
    'full_name', v_student.full_name,
    'batch_name', v_student.batch_name,
    'teacher_id', v_student.teacher_id,
    'teacher_name', coalesce(v_teacher, 'Your teacher')
  );
end;
$$;
revoke all on function public.redeem_magic_link(text) from public, anon, authenticated;
grant execute on function public.redeem_magic_link(text) to anon, authenticated;

create or replace function public.my_student_link(p_student_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_owner uuid;
  v_token text;
begin
  if me is null then
    raise exception 'sign in again to manage Student Hub' using errcode = '28000';
  end if;

  select s.teacher_id into v_owner from public.students s where s.id = p_student_id;
  if v_owner is null or v_owner <> me then
    raise exception 'this student is not on your roster' using errcode = '22023';
  end if;

  select l.token into v_token
    from public.magic_links l
   where l.student_id = p_student_id and not l.is_used and l.expires_at > now()
   order by l.created_at desc
   limit 1;

  return v_token;
end;
$$;
revoke all on function public.my_student_link(uuid) from public, anon, authenticated;
grant execute on function public.my_student_link(uuid) to authenticated;

-- Same body as 20261125200000; only has_active_link now ignores expired links.
create or replace function public.sync_my_students(
  p_batch_name text,
  p_teacher_name text,
  p_students jsonb
)
returns table (
  student_id uuid,
  full_name text,
  is_activated boolean,
  has_active_link boolean,
  last_seen_at timestamptz,
  access_status text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_batch text := btrim(coalesce(p_batch_name, ''));
  v_name text;
  v_teacher text := btrim(coalesce(p_teacher_name, ''));
  v_names text[] := '{}';
begin
  if me is null then
    raise exception 'sign in again to manage Student Hub' using errcode = '28000';
  end if;
  if v_batch = '' then
    raise exception 'choose a batch first' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_students, '[]'::jsonb)) = 'array' then
    for v_name in select btrim(item ->> 'name') from jsonb_array_elements(p_students) as item loop
      if v_name is null or v_name = '' then
        continue;
      end if;
      v_names := v_names || v_name;
      insert into public.students as s (teacher_id, full_name, batch_name)
      values (me, v_name, v_batch)
      on conflict on constraint students_roster_key do nothing;
    end loop;
  end if;

  /* Removed from the batch (or deleted from the roster): the row and everything hanging off it go.
     Only prunes against a real roster — an empty payload means "nothing loaded yet", not "everyone left". */
  if coalesce(array_length(v_names, 1), 0) > 0 then
    delete from public.students s
     where s.teacher_id = me
       and s.batch_name = v_batch
       and not (s.full_name = any (v_names));
  end if;

  if v_teacher <> '' then
    update public.profiles set name = v_teacher, updated_at = now()
     where id = me and coalesce(btrim(name), '') = '';
  end if;

  return query
    select s.id,
           s.full_name,
           s.is_activated,
           exists (
             select 1 from public.magic_links l
              where l.student_id = s.id and not l.is_used and l.expires_at > now()
           ) as has_active_link,
           s.last_seen_at,
           s.access_status
      from public.students s
     where s.teacher_id = me
       and s.batch_name = v_batch
       and s.full_name = any (v_names)
     order by s.full_name;
end;
$$;
revoke all on function public.sync_my_students(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_my_students(text, text, jsonb) to authenticated;

/* -----------------------------------------------------------------------------------------------
   5. Activity log: the server decides what was opened.
      The id and title used to be whatever the phone sent, so a random id per call skipped the
      five-minute dedupe (unlimited rows) and a student could write any text into the teacher's log.
      Now the id must be a note or class of that student's own batch and the title comes from it.
   ----------------------------------------------------------------------------------------------- */
create or replace function public.log_student_activity(
  p_device_token text,
  p_type text,
  p_ref_id uuid,
  p_ref_title text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_student public.students;
  v_type text := btrim(coalesce(p_type, ''));
  v_title text;
begin
  if v_type not in ('note_opened', 'class_attended') then
    return jsonb_build_object('error', 'unknown activity');
  end if;
  if p_device_token is null or length(btrim(p_device_token)) < 16 then
    return jsonb_build_object('error', 'unknown device');
  end if;

  select s.* into v_student from public.students s where s.device_token = btrim(p_device_token);
  if v_student.id is null or v_student.access_status not in ('active', 'paid') then
    return jsonb_build_object('error', 'unknown device');
  end if;

  if v_type = 'note_opened' then
    select n.title into v_title
      from public.student_notes n
     where n.id = p_ref_id
       and n.teacher_id = v_student.teacher_id
       and lower(btrim(n.batch_name)) = lower(btrim(v_student.batch_name));
  else
    select coalesce(nullif(btrim(m.meeting_title), ''), nullif(btrim(m.topic), ''), 'Live class') into v_title
      from public.live_meetings m
     where m.id = p_ref_id
       and m.teacher_id = v_student.teacher_id
       and lower(btrim(m.batch_name)) = lower(btrim(v_student.batch_name));
  end if;
  if not found then
    return jsonb_build_object('error', 'unknown activity');
  end if;

  -- This update also holds the student row, so parallel calls reach the dedupe check one by one.
  update public.students set last_seen_at = now() where id = v_student.id;

  if exists (
    select 1 from public.student_activity_logs l
     where l.student_id = v_student.id
       and l.activity_type = v_type
       and l.reference_id = p_ref_id
       and l.created_at > now() - interval '5 minutes'
  ) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  insert into public.student_activity_logs (student_id, teacher_id, activity_type, reference_id, reference_title)
  values (v_student.id, v_student.teacher_id, v_type, p_ref_id, left(btrim(coalesce(v_title, '')), 160));
  return jsonb_build_object('ok', true, 'duplicate', false);
end;
$$;
revoke all on function public.log_student_activity(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.log_student_activity(text, text, uuid, text) to anon, authenticated;

/* -----------------------------------------------------------------------------------------------
   6. The address on a profile always comes from the signed-in account, never from the request.
      email_canonical was client-written and unique, so a user could store someone else's address and
      lock them out of signing up, or skip the "one mailbox, one account" rule entirely.
      Mirrors canonicalEmail() in src/lib/email.ts.
   ----------------------------------------------------------------------------------------------- */
create or replace function public.canonical_email(p_email text)
returns text
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select case
    when parts is null then e
    when parts[2] in ('gmail.com', 'googlemail.com')
      then replace(split_part(parts[1], '+', 1), '.', '') || '@gmail.com'
    else e
  end
  from (select lower(btrim(p_email)) as e, regexp_match(lower(btrim(p_email)), '^(.+)@([^@]*)$') as parts) x
$$;
revoke all on function public.canonical_email(text) from public, anon, authenticated;
grant execute on function public.canonical_email(text) to service_role;

create or replace function public.profile_email_from_account()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
begin
  select u.email into v_email from auth.users u where u.id = new.id;
  new.email := lower(coalesce(v_email, ''));
  new.email_canonical := nullif(public.canonical_email(coalesce(v_email, '')), '');
  return new;
end $$;
revoke all on function public.profile_email_from_account() from public, anon, authenticated;

drop trigger if exists profile_email_from_account on public.profiles;
create trigger profile_email_from_account
  before insert or update on public.profiles
  for each row execute function public.profile_email_from_account();

/* -----------------------------------------------------------------------------------------------
   7. Least privilege. RLS does not cover TRUNCATE, and the reporting views were granted to everyone.
   ----------------------------------------------------------------------------------------------- */
revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
revoke all on public.sync_log from public, anon, authenticated;
grant select on public.sync_log to authenticated;

do $$
declare
  v text;
begin
  foreach v in array array['v_batches', 'v_students', 'v_attendance', 'v_payments', 'v_charges', 'v_adjustments'] loop
    if to_regclass('public.' || v) is not null then
      execute format('revoke all on public.%I from public, anon, authenticated', v);
      execute format('grant select on public.%I to authenticated', v);
    end if;
  end loop;
end $$;

/* A table, view or sequence added later starts closed instead of open to anon. PostgreSQL's built-in
   EXECUTE-to-PUBLIC on new functions cannot be removed per schema, so every new function still needs
   its own "revoke all ... from public". */
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

commit;
