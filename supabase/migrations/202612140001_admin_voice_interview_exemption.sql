-- Explicit administrator exemption for accounts that cannot complete the voice interview.
-- This is not a fabricated interview: the account-level flag is auditable in gamdir_profiles.
-- Document approval and task assignment remain separate requirements.
BEGIN;

CREATE OR REPLACE FUNCTION public.gamdir_voice_interview_is_approved(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    coalesce((
      SELECT profile.voice_interview_exempt
        FROM public.gamdir_profiles profile
       WHERE profile.id = p_user_id
    ), false)
    OR EXISTS (
      SELECT 1
        FROM public.gamdir_voice_interviews i
       WHERE i.user_id = p_user_id
         AND i.status = 'approved'
         AND jsonb_array_length(i.answers) = 5
         AND (i.auto_approved IS TRUE OR (i.reviewed_by IS NOT NULL AND i.reviewed_at IS NOT NULL))
    );
$$;

REVOKE ALL ON FUNCTION public.gamdir_voice_interview_is_approved(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_interview_is_approved(uuid) TO service_role;

-- Task qualification still requires the latest Certificate and Resume verification
-- to be approved, reviewed, and present in the private qualification bucket.
CREATE OR REPLACE FUNCTION public.gamdir_qualification_is_complete(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.gamdir_verifications v
     WHERE v.id = (
       SELECT id
         FROM public.gamdir_verifications
        WHERE user_id = p_user_id
        ORDER BY submitted_at DESC, id DESC
        LIMIT 1
     )
       AND v.status = 'approved'
       AND v.reviewed_by IS NOT NULL
       AND v.reviewed_at IS NOT NULL
       AND v.certificate_file_path IS NOT NULL
       AND v.resume_file_path IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM storage.objects
          WHERE bucket_id = 'gamdir-qualification-documents'
            AND name = v.certificate_file_path
       )
       AND EXISTS (
         SELECT 1 FROM storage.objects
          WHERE bucket_id = 'gamdir-qualification-documents'
            AND name = v.resume_file_path
       )
       AND public.gamdir_voice_interview_is_approved(p_user_id)
  );
$$;

REVOKE ALL ON FUNCTION public.gamdir_qualification_is_complete(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_qualification_is_complete(uuid) TO service_role;

COMMIT;
