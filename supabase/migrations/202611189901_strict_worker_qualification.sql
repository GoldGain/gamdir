-- Qualification is sequential: private documents, admin document approval, then
-- an 8/10 assessment and a separate admin decision. No legacy tier is revoked.
ALTER TABLE public.gamdir_verifications
  ADD COLUMN IF NOT EXISTS certificate_file_path text,
  ADD COLUMN IF NOT EXISTS resume_file_path text,
  ADD COLUMN IF NOT EXISTS certificate_verification_status text NOT NULL DEFAULT 'not_checked';
ALTER TABLE public.gamdir_verifications DROP CONSTRAINT IF EXISTS gamdir_verifications_certificate_verification_status_check;
ALTER TABLE public.gamdir_verifications ADD CONSTRAINT gamdir_verifications_certificate_verification_status_check
  CHECK (certificate_verification_status IN ('not_checked', 'valid', 'invalid', 'unavailable'));
ALTER TABLE public.gamdir_assessment_challenges
  ADD COLUMN IF NOT EXISTS verification_id uuid REFERENCES public.gamdir_verifications(id);
ALTER TABLE public.gamdir_assessment_attempts DROP CONSTRAINT IF EXISTS gamdir_assessment_attempts_review_status_check;
ALTER TABLE public.gamdir_assessment_attempts ADD CONSTRAINT gamdir_assessment_attempts_review_status_check
  CHECK (review_status IN ('pending_review', 'pending_admin_review', 'approved', 'rejected', 'not_required', 'legacy_approved'));

-- Preserve legacy challenge records, but never let them remain actionable.
UPDATE public.gamdir_assessment_challenges SET status = 'expired'
 WHERE status = 'open' AND assessment_version <> '2026-11-v3';

-- No public/anonymous storage policies. Access is exclusively via the trusted server.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('gamdir-qualification-documents', 'gamdir-qualification-documents', false, 2097152,
        ARRAY['application/pdf','image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.require_gamdir_approved_documents(p_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_doc public.gamdir_verifications%ROWTYPE;
BEGIN
  SELECT * INTO v_doc FROM public.gamdir_verifications
    WHERE user_id = p_user_id ORDER BY submitted_at DESC, id DESC LIMIT 1;
  IF NOT FOUND OR v_doc.status IS DISTINCT FROM 'approved' OR v_doc.reviewed_by IS NULL OR v_doc.reviewed_at IS NULL
     OR v_doc.certificate_file_path IS NULL OR v_doc.resume_file_path IS NULL
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v_doc.certificate_file_path)
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v_doc.resume_file_path) THEN
    RAISE EXCEPTION 'documents_not_approved' USING ERRCODE = 'P0001';
  END IF;
  RETURN v_doc.id;
END; $$;
REVOKE ALL ON FUNCTION public.require_gamdir_approved_documents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.require_gamdir_approved_documents(uuid) TO service_role;

-- A tier alone is not sufficient: the current approved document record and a
-- subsequently issued, passing v3 assessment must both be admin-approved.
CREATE OR REPLACE FUNCTION public.gamdir_qualification_is_complete(p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.gamdir_verifications v
    JOIN public.gamdir_assessment_challenges c ON c.verification_id = v.id AND c.user_id = v.user_id AND c.assessment_version = '2026-11-v3'
    JOIN public.gamdir_assessment_attempts a ON a.challenge_id = c.id AND a.user_id = v.user_id
    WHERE v.id = (SELECT id FROM public.gamdir_verifications WHERE user_id = p_user_id ORDER BY submitted_at DESC, id DESC LIMIT 1)
      AND v.status = 'approved' AND v.reviewed_by IS NOT NULL AND c.created_at >= v.reviewed_at
      AND v.certificate_file_path IS NOT NULL AND v.resume_file_path IS NOT NULL
      AND EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v.certificate_file_path)
      AND EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v.resume_file_path)
      AND a.assessment_version = '2026-11-v3' AND a.passed AND a.score >= 8 AND a.review_status = 'approved'
      AND a.id = (SELECT id FROM public.gamdir_assessment_attempts WHERE user_id = p_user_id ORDER BY submitted_at DESC, id DESC LIMIT 1)
      AND a.reviewed_by IS NOT NULL AND a.submitted_at >= v.reviewed_at
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_qualification_is_complete(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_qualification_is_complete(uuid) TO service_role;

-- When the migration role owns storage.objects, add a defensive restrictive
-- policy. Supabase may retain that ownership itself; in that case fail closed
-- unless the only public-client policies are the known avatar-only policies.
-- The private bucket has no client policy; the trusted service role bypasses RLS.
DO $storage_policy$
DECLARE v_owner name;
BEGIN
  SELECT pg_get_userbyid(c.relowner) INTO v_owner
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'storage' AND c.relname = 'objects';
  IF pg_has_role(current_user, v_owner, 'USAGE') THEN
    EXECUTE 'DROP POLICY IF EXISTS gamdir_qualification_private_bucket ON storage.objects';
    EXECUTE 'CREATE POLICY gamdir_qualification_private_bucket ON storage.objects AS RESTRICTIVE FOR ALL TO anon, authenticated USING (bucket_id <> ''gamdir-qualification-documents'') WITH CHECK (bucket_id <> ''gamdir-qualification-documents'')';
  ELSIF EXISTS (
    SELECT 1 FROM pg_policies p
     WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
       AND p.roles && ARRAY['public','anon','authenticated']::name[]
       AND NOT (
         p.roles = ARRAY['authenticated']::name[] AND (
           (p.policyname = 'avatars_insert_own' AND p.cmd = 'INSERT' AND p.qual IS NULL AND p.with_check = '((bucket_id = ''avatars''::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))') OR
           (p.policyname = 'avatars_select_own' AND p.cmd = 'SELECT' AND p.qual = '((bucket_id = ''avatars''::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))' AND p.with_check IS NULL) OR
           (p.policyname = 'avatars_update_own' AND p.cmd = 'UPDATE' AND p.qual = '((bucket_id = ''avatars''::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))' AND p.with_check IS NULL)
         )
       )
  ) THEN
    RAISE EXCEPTION 'unexpected_storage_policy_review_required' USING ERRCODE = '42501';
  END IF;
END;
$storage_policy$;

-- Disable the ID-only route; all new requests must reference two stored files.
CREATE OR REPLACE FUNCTION public.submit_gamdir_verification(
  p_user_id uuid, p_certificate_id text, p_issuer text, p_holder_name text,
  p_holder_attested boolean, p_evidence_url text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN RAISE EXCEPTION 'legacy_verification_disabled' USING ERRCODE = '0A000'; END; $$;
REVOKE ALL ON FUNCTION public.submit_gamdir_verification(uuid, text, text, text, boolean, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_gamdir_verification_v2(
  p_user_id uuid, p_certificate_id text, p_issuer text, p_holder_name text,
  p_holder_attested boolean, p_evidence_url text, p_certificate_file_path text, p_resume_file_path text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; v_last timestamptz; v_tier integer; v_now timestamptz;
BEGIN
  IF p_user_id IS NULL OR length(trim(coalesce(p_certificate_id, ''))) NOT BETWEEN 2 AND 160
     OR length(trim(coalesce(p_issuer, ''))) NOT BETWEEN 2 AND 100
     OR length(trim(coalesce(p_holder_name, ''))) NOT BETWEEN 2 AND 150
     OR p_holder_attested IS DISTINCT FROM true
     OR (p_evidence_url IS NOT NULL AND (length(p_evidence_url) > 2048 OR p_evidence_url !~ '^https://'))
     OR p_certificate_file_path IS NULL OR p_resume_file_path IS NULL
     OR p_certificate_file_path !~ ('^' || p_user_id::text || '/[0-9a-f-]{36}/certificate\.(pdf|png|jpg|webp)$')
     OR p_resume_file_path !~ ('^' || p_user_id::text || '/[0-9a-f-]{36}/resume\.pdf$')
     OR split_part(p_certificate_file_path, '/', 2) <> split_part(p_resume_file_path, '/', 2)
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = p_certificate_file_path)
     OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = p_resume_file_path) THEN
    RAISE EXCEPTION 'invalid_certificate_submission' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  v_now := clock_timestamp();
  SELECT tier_level INTO v_tier FROM public.gamdir_profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  IF public.gamdir_qualification_is_complete(p_user_id) THEN RAISE EXCEPTION 'already_qualified' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.gamdir_verifications WHERE user_id = p_user_id AND status = 'pending') THEN
    RAISE EXCEPTION 'certificate_pending' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.gamdir_assessment_attempts WHERE user_id = p_user_id AND review_status IN ('pending_review', 'pending_admin_review')) THEN
    RAISE EXCEPTION 'assessment_review_pending' USING ERRCODE = 'P0001';
  END IF;
  SELECT submitted_at INTO v_last FROM public.gamdir_verifications WHERE user_id = p_user_id ORDER BY submitted_at DESC LIMIT 1;
  IF v_last IS NOT NULL AND v_last > v_now - interval '60 seconds' THEN RAISE EXCEPTION 'certificate_rate_limited' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.gamdir_verifications (user_id, certificate_id, issuer, holder_name, holder_attested, holder_attested_at,
     evidence_url, tier_awarded, status, reviewer_note, submitted_at, certificate_file_path, resume_file_path)
  VALUES (p_user_id, trim(p_certificate_id), trim(p_issuer), trim(p_holder_name), true, v_now,
     p_evidence_url, NULL, 'pending', 'Awaiting document and identity review.', v_now, p_certificate_file_path, p_resume_file_path)
  RETURNING id INTO v_id;
  RETURN v_id;
END; $$;
REVOKE ALL ON FUNCTION public.submit_gamdir_verification_v2(uuid,text,text,text,boolean,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_verification_v2(uuid,text,text,text,boolean,text,text,text) TO service_role;

-- Existing admin action remains compatible, but document approval never unlocks access.
CREATE OR REPLACE FUNCTION public.review_gamdir_certificate(
  p_verification_id uuid, p_reviewer_id uuid, p_decision text, p_note text, p_holder_confirmed boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_user_id uuid; v_doc public.gamdir_verifications%ROWTYPE; v_now timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id
                 WHERE p.id = p_reviewer_id AND p.role = 'admin' AND a.status = 'active') THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') OR p_decision IS NULL THEN RAISE EXCEPTION 'review_decision_required' USING ERRCODE = '22023'; END IF;
  IF p_decision = 'rejected' AND length(trim(coalesce(p_note, ''))) < 12 THEN RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023'; END IF;
  IF p_decision = 'approved' AND (length(trim(coalesce(p_note, ''))) < 30 OR lower(trim(p_note)) NOT LIKE 'identity source:%' OR p_holder_confirmed IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'independent_identity_source_required' USING ERRCODE = '22023';
  END IF;
  SELECT user_id INTO v_user_id FROM public.gamdir_verifications WHERE id = p_verification_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'verification_not_pending' USING ERRCODE = 'P0001'; END IF;
  IF v_user_id = p_reviewer_id THEN RAISE EXCEPTION 'reviewer_cannot_approve_self' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));
  PERFORM 1 FROM public.gamdir_profiles WHERE id = v_user_id FOR UPDATE;
  SELECT * INTO v_doc FROM public.gamdir_verifications WHERE id = p_verification_id FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'pending' THEN RAISE EXCEPTION 'verification_not_pending' USING ERRCODE = 'P0001'; END IF;
  IF p_decision = 'approved' AND (v_doc.holder_attested IS DISTINCT FROM true OR v_doc.certificate_file_path IS NULL OR v_doc.resume_file_path IS NULL
       OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v_doc.certificate_file_path)
       OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = v_doc.resume_file_path)) THEN
    RAISE EXCEPTION 'applicant_attestation_and_documents_required' USING ERRCODE = '22023';
  END IF;
  v_now := clock_timestamp();
  UPDATE public.gamdir_verifications SET status = p_decision, tier_awarded = NULL, reviewer_note = trim(p_note),
    reviewed_by = p_reviewer_id, reviewed_at = v_now WHERE id = p_verification_id;
END; $$;
REVOKE ALL ON FUNCTION public.review_gamdir_certificate(uuid,uuid,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_gamdir_certificate(uuid,uuid,text,text,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.start_gamdir_assessment(
  p_user_id uuid,
  p_question_ids text[],
  p_version text
)
RETURNS TABLE (challenge_id uuid, question_ids text[], expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tier integer;
  v_latest record;
  v_challenge public.gamdir_assessment_challenges%ROWTYPE;
  v_document_id uuid;
  v_now timestamptz;
  v_unique_count integer;
BEGIN
  IF p_user_id IS NULL OR p_version IS DISTINCT FROM '2026-11-v3' OR p_question_ids IS NULL THEN
    RAISE EXCEPTION 'invalid_assessment_challenge' USING ERRCODE = '22023';
  END IF;
  IF cardinality(p_question_ids) <> 10 THEN
    RAISE EXCEPTION 'invalid_assessment_question_count' USING ERRCODE = '22023';
  END IF;
  SELECT count(DISTINCT item_id) INTO v_unique_count FROM unnest(p_question_ids) AS items(item_id);
  IF v_unique_count <> 10 OR EXISTS (SELECT 1 FROM unnest(p_question_ids) AS items(item_id) WHERE length(item_id) < 3 OR length(item_id) > 80) THEN
    RAISE EXCEPTION 'invalid_assessment_question_set' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  v_now := clock_timestamp();
  SELECT profile.tier_level INTO v_tier
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  IF public.gamdir_qualification_is_complete(p_user_id) THEN RAISE EXCEPTION 'assessment_already_qualified' USING ERRCODE = 'P0001'; END IF;
  v_document_id := public.require_gamdir_approved_documents(p_user_id);

  SELECT attempt.cooldown_until, attempt.review_status, attempt.question_ids
    INTO v_latest
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.user_id = p_user_id
   ORDER BY attempt.submitted_at DESC
   LIMIT 1
   FOR UPDATE;
  IF v_latest.review_status IN ('pending_review', 'pending_admin_review') THEN RAISE EXCEPTION 'assessment_review_pending' USING ERRCODE = 'P0001'; END IF;
  IF v_latest.cooldown_until IS NOT NULL AND v_latest.cooldown_until > v_now THEN RAISE EXCEPTION 'assessment_cooldown' USING ERRCODE = 'P0001'; END IF;
  IF v_latest.question_ids IS NOT NULL AND p_question_ids && v_latest.question_ids THEN
    RAISE EXCEPTION 'assessment_repeated_question' USING ERRCODE = '22023';
  END IF;

  SELECT challenge.* INTO v_challenge
    FROM public.gamdir_assessment_challenges AS challenge
   WHERE challenge.user_id = p_user_id AND challenge.status = 'open' AND challenge.expires_at > v_now AND challenge.assessment_version = p_version AND challenge.verification_id = v_document_id
   ORDER BY challenge.created_at DESC
   LIMIT 1
   FOR UPDATE;
  IF FOUND THEN
    RETURN QUERY SELECT v_challenge.id, v_challenge.question_ids, v_challenge.expires_at;
    RETURN;
  END IF;

  UPDATE public.gamdir_assessment_challenges AS challenge
     SET status = 'expired'
   WHERE challenge.user_id = p_user_id AND challenge.status = 'open' AND (challenge.expires_at <= v_now OR challenge.assessment_version <> p_version OR challenge.verification_id IS DISTINCT FROM v_document_id);

  RETURN QUERY
  INSERT INTO public.gamdir_assessment_challenges (user_id, question_ids, assessment_version, verification_id, created_at, expires_at)
  VALUES (p_user_id, p_question_ids, p_version, v_document_id, v_now, v_now + interval '45 minutes')
  RETURNING id, gamdir_assessment_challenges.question_ids, gamdir_assessment_challenges.expires_at;
END;
$$;
REVOKE ALL ON FUNCTION public.start_gamdir_assessment(uuid, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_gamdir_assessment(uuid, text[], text) TO service_role;


CREATE OR REPLACE FUNCTION public.submit_gamdir_assessment_v2(
  p_user_id uuid,
  p_challenge_id uuid,
  p_score smallint,
  p_answers jsonb,
  p_question_ids text[],
  p_version text
)
RETURNS TABLE (attempt_id uuid, score smallint, passed boolean, review_status text, cooldown_until timestamptz, submitted_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile_tier integer;
  v_latest record;
  v_challenge public.gamdir_assessment_challenges%ROWTYPE;
  v_document_id uuid;
  v_answer_ids text[];
  v_now timestamptz;
  v_cooldown_until timestamptz;
  v_review_status text;
  v_attempt_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_challenge_id IS NULL OR p_score IS NULL OR p_score < 0 OR p_score > 10
     OR p_version IS DISTINCT FROM '2026-11-v3' OR p_question_ids IS NULL THEN
    RAISE EXCEPTION 'invalid_assessment_submission' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_answers) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_assessment_answers' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(p_answers) <> 10 THEN RAISE EXCEPTION 'invalid_assessment_answer_count' USING ERRCODE = '22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  v_now := clock_timestamp();
  SELECT profile.tier_level INTO v_profile_tier
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  IF public.gamdir_qualification_is_complete(p_user_id) THEN RAISE EXCEPTION 'assessment_already_qualified' USING ERRCODE = 'P0001'; END IF;
  v_document_id := public.require_gamdir_approved_documents(p_user_id);

  SELECT attempt.cooldown_until, attempt.review_status
    INTO v_latest
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.user_id = p_user_id
   ORDER BY attempt.submitted_at DESC
   LIMIT 1
   FOR UPDATE;
  IF v_latest.review_status IN ('pending_review', 'pending_admin_review') THEN RAISE EXCEPTION 'assessment_review_pending' USING ERRCODE = 'P0001'; END IF;
  IF v_latest.cooldown_until IS NOT NULL AND v_latest.cooldown_until > v_now THEN RAISE EXCEPTION 'assessment_cooldown' USING ERRCODE = 'P0001'; END IF;

  SELECT challenge.* INTO v_challenge
    FROM public.gamdir_assessment_challenges AS challenge
   WHERE challenge.id = p_challenge_id AND challenge.user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND OR v_challenge.status <> 'open' OR v_challenge.expires_at <= v_now
     OR v_challenge.assessment_version <> p_version OR v_challenge.verification_id IS DISTINCT FROM v_document_id OR v_challenge.question_ids IS DISTINCT FROM p_question_ids THEN
    RAISE EXCEPTION 'assessment_challenge_expired_or_invalid' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(answer.value ->> 'question_id' ORDER BY answer.ordinality)
    INTO v_answer_ids
    FROM jsonb_array_elements(p_answers) WITH ORDINALITY AS answer(value, ordinality);
  IF v_answer_ids IS DISTINCT FROM v_challenge.question_ids THEN
    RAISE EXCEPTION 'assessment_answer_set_mismatch' USING ERRCODE = '22023';
  END IF;

  IF p_score >= 8 THEN
    v_review_status := 'pending_admin_review';
  ELSE
    v_review_status := 'not_required';
    v_cooldown_until := v_now + interval '24 hours';
  END IF;

  INSERT INTO public.gamdir_assessment_attempts (
    user_id, score, passed, answers, assessment_version, cooldown_until, submitted_at,
    review_status, question_ids, challenge_id
  ) VALUES (
    p_user_id, p_score, p_score >= 8, p_answers, p_version, v_cooldown_until, v_now,
    v_review_status, p_question_ids, p_challenge_id
  ) RETURNING id INTO v_attempt_id;

  UPDATE public.gamdir_assessment_challenges
     SET status = 'submitted', submitted_at = v_now
   WHERE id = p_challenge_id;

  RETURN QUERY SELECT v_attempt_id, p_score, p_score >= 8, v_review_status, v_cooldown_until, v_now;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_gamdir_assessment_v2(uuid, uuid, smallint, jsonb, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_gamdir_assessment_v2(uuid, uuid, smallint, jsonb, text[], text) TO service_role;


CREATE OR REPLACE FUNCTION public.review_gamdir_assessment_attempt(
  p_attempt_id uuid,
  p_reviewer_id uuid,
  p_decision text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_score smallint;
  v_passed boolean;
  v_review_status text;
  v_reviewer_role text;
  v_profile_tier integer;
  v_document_id uuid;
  v_now timestamptz := clock_timestamp();
BEGIN
  SELECT profile.role INTO v_reviewer_role
    FROM public.gamdir_profiles AS profile
   JOIN public.gamdir_accounts AS reviewer ON reviewer.id = profile.id AND reviewer.status = 'active'
   WHERE profile.id = p_reviewer_id;
  IF v_reviewer_role IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501'; END IF;
  IF p_decision NOT IN ('approved', 'rejected') OR length(trim(coalesce(p_note, ''))) < 12 THEN
    RAISE EXCEPTION 'assessment_review_note_and_decision_required' USING ERRCODE = '22023';
  END IF;

  SELECT attempt.user_id INTO v_user_id
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.id = p_attempt_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'assessment_not_pending_review' USING ERRCODE = 'P0001'; END IF;
  IF v_user_id = p_reviewer_id THEN RAISE EXCEPTION 'reviewer_cannot_approve_self' USING ERRCODE = '42501'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));
  SELECT profile.tier_level INTO v_profile_tier
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = v_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  IF public.gamdir_qualification_is_complete(v_user_id) THEN RAISE EXCEPTION 'assessment_user_already_qualified' USING ERRCODE = 'P0001'; END IF;
  IF p_decision = 'approved' THEN v_document_id := public.require_gamdir_approved_documents(v_user_id); END IF;

  SELECT attempt.score, attempt.passed, attempt.review_status
    INTO v_score, v_passed, v_review_status
    FROM public.gamdir_assessment_attempts AS attempt
   WHERE attempt.id = p_attempt_id
   FOR UPDATE;
  IF NOT FOUND OR v_review_status NOT IN ('pending_review', 'pending_admin_review') OR v_passed IS DISTINCT FROM true OR v_score < 8 THEN
    RAISE EXCEPTION 'assessment_not_pending_review' USING ERRCODE = 'P0001';
  END IF;

  IF p_decision = 'approved' AND NOT EXISTS (SELECT 1 FROM public.gamdir_assessment_attempts a JOIN public.gamdir_assessment_challenges c ON c.id = a.challenge_id WHERE a.id = p_attempt_id AND a.assessment_version = '2026-11-v3' AND c.assessment_version = '2026-11-v3' AND c.verification_id = v_document_id) THEN
    RAISE EXCEPTION 'assessment_document_mismatch' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.gamdir_assessment_reviews (attempt_id, reviewer_id, decision, note, created_at)
  VALUES (p_attempt_id, p_reviewer_id, p_decision, trim(p_note), v_now);

  UPDATE public.gamdir_assessment_attempts
     SET review_status = p_decision,
         reviewer_note = trim(p_note),
         reviewed_by = p_reviewer_id,
         reviewed_at = v_now,
         cooldown_until = CASE WHEN p_decision = 'rejected' THEN v_now + interval '24 hours' ELSE cooldown_until END
   WHERE id = p_attempt_id;

  IF p_decision = 'approved' THEN
    UPDATE public.gamdir_profiles
       SET tier_level = greatest(tier_level, 1),
           verification_method = 'assessment',
           verified_at = v_now
     WHERE id = v_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'gamdir_profile_not_found' USING ERRCODE = 'P0002'; END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.review_gamdir_assessment_attempt(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_gamdir_assessment_attempt(uuid, uuid, text, text) TO service_role;
