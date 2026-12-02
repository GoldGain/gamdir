-- Admin approval is a single decision, not a text-attestation workflow.
-- The DB records the approver and timestamp; approving documents unlocks
-- assessment only and does not grant task qualification.
REVOKE ALL ON FUNCTION public.review_gamdir_certificate(uuid,uuid,text,text,boolean)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.review_gamdir_certificate(
  p_verification_id uuid,
  p_reviewer_id uuid,
  p_decision text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_doc public.gamdir_verifications%ROWTYPE;
  v_now timestamptz;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
    JOIN public.gamdir_accounts AS account ON account.id = profile.id
    WHERE profile.id = p_reviewer_id AND profile.role = 'admin' AND account.status = 'active'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'review_decision_required' USING ERRCODE = '22023';
  END IF;
  IF p_decision = 'rejected' AND length(trim(coalesce(p_note, ''))) < 12 THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_doc
    FROM public.gamdir_verifications
    WHERE id = p_verification_id
    FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'pending' THEN
    RAISE EXCEPTION 'verification_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF v_doc.user_id = p_reviewer_id THEN
    RAISE EXCEPTION 'reviewer_cannot_approve_self' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_doc.user_id::text, 0));
  PERFORM 1 FROM public.gamdir_profiles WHERE id = v_doc.user_id FOR UPDATE;
  SELECT * INTO v_doc
    FROM public.gamdir_verifications
    WHERE id = p_verification_id
    FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'pending' THEN
    RAISE EXCEPTION 'verification_not_pending' USING ERRCODE = 'P0001';
  END IF;

  -- These are applicant-side submission and file-integrity safeguards. No
  -- issuer-specific or admin-typed identity-source phrase is required.
  IF p_decision = 'approved' AND (
       v_doc.holder_attested IS DISTINCT FROM true
       OR v_doc.certificate_file_path IS NULL
       OR v_doc.resume_file_path IS NULL
       OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v_doc.certificate_file_path)
       OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v_doc.resume_file_path)
     ) THEN
    RAISE EXCEPTION 'applicant_attestation_and_documents_required' USING ERRCODE = '22023';
  END IF;

  v_now := clock_timestamp();
  UPDATE public.gamdir_verifications
     SET status = p_decision,
         tier_awarded = NULL,
         reviewer_note = CASE
           WHEN p_decision = 'approved' THEN 'Approved manually by Admin on ' || to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
           ELSE trim(p_note)
         END,
         reviewed_by = p_reviewer_id,
         reviewed_at = v_now
   WHERE id = p_verification_id;
END;
$$;
REVOKE ALL ON FUNCTION public.review_gamdir_certificate(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_gamdir_certificate(uuid,uuid,text,text) TO service_role;
