-- Supabase default privileges can grant broad access to service_role on new tables.
-- Keep the revision audit append-only even for the application service role.
BEGIN;
REVOKE ALL ON public.gamdir_task_submission_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.gamdir_task_submission_history TO service_role;
COMMIT;
