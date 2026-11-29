-- Lock down sync_my_students at the grant layer (parity with the live project).
--
-- 20261125200000_link_recopy_and_revoke.sql drops and recreates public.sync_my_students(text, text,
-- jsonb) so the return type can carry access_status. A freshly created function carries Postgres's
-- default EXECUTE grant for PUBLIC, and that migration only re-locked my_student_link, leaving anon
-- with EXECUTE on the new body. The function itself still refuses an anonymous caller ('sign in again
-- to manage Student Hub'), so no data was reachable — but the live project has the grant revoked and a
-- security-definer RPC should not be callable by anon at all. Replay-safe.

revoke all on function public.sync_my_students(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_my_students(text, text, jsonb) to authenticated;
