CREATE OR REPLACE FUNCTION public.review_gamdir_certificate(
  p_verification_id uuid,
  p_reviewer_id uuid,
  p_decision text,
  p_note text,
  p_holder_confirmed boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_status text;
  v_holder_attested boolean;
  v_reviewer_role text;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT p.role INTO v_reviewer_role
    FROM public.gamdir_profiles AS p
   WHERE p.id = p_reviewer_id;
  IF v_reviewer_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'review_decision_required' USING ERRCODE = '22023';
  END IF;
  IF p_decision = 'rejected' AND length(trim(coalesce(p_note, ''))) < 12 THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023';
  END IF;
  IF p_decision = 'approved' AND (
       length(trim(coalesce(p_note, ''))) < 30
       OR lower(trim(p_note)) NOT LIKE 'identity source:%'
       OR p_holder_confirmed IS DISTINCT FROM true
     ) THEN
    RAISE EXCEPTION 'independent_identity_source_required' USING ERRCODE = '22023';
  END IF;

  SELECT v.user_id, v.status, v.holder_attested
    INTO v_user_id, v_status, v_holder_attested
    FROM public.gamdir_verifications AS v
   WHERE v.id = p_verification_id
   FOR UPDATE;
  IF NOT FOUND OR v_status <> 'pending' THEN
    RAISE EXCEPTION 'verification_not_pending' USING ERRCODE = 'P0001';
  END IF;
  IF p_decision = 'approved' AND v_holder_attested IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'applicant_attestation_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.gamdir_verifications
     SET status = p_decision,
         tier_awarded = CASE WHEN p_decision = 'approved' THEN 1 ELSE NULL END,
         reviewer_note = trim(p_note),
         reviewed_by = p_reviewer_id,
         reviewed_at = v_now
   WHERE id = p_verification_id;

  IF p_decision = 'approved' THEN
    UPDATE public.gamdir_profiles
       SET tier_level = 1,
           verification_method = 'certificate',
           verified_at = v_now
     WHERE id = v_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002';
    END IF;
  END IF;
END;
$$;
