-- The onboarding flow is now: voice interview -> documents -> admin document review -> task access.
-- The legacy written-assessment tables remain for audit history, but they no longer gate access.
BEGIN;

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
