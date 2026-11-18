-- Admin account controls, encrypted withdrawal preferences, auditable manual payouts,
-- and the previously verified sample-only exercise catalog.

ALTER TABLE public.gamdir_accounts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS banned_at timestamptz,
  ADD COLUMN IF NOT EXISTS banned_by uuid REFERENCES public.gamdir_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ban_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'gamdir_accounts_status_check'
       AND conrelid = 'public.gamdir_accounts'::regclass
  ) THEN
    ALTER TABLE public.gamdir_accounts
      ADD CONSTRAINT gamdir_accounts_status_check CHECK (status IN ('active', 'banned'));
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.gamdir_account_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  previous_status text NOT NULL CHECK (previous_status IN ('active', 'banned')),
  new_status text NOT NULL CHECK (new_status IN ('active', 'banned')),
  note text NOT NULL CHECK (length(trim(note)) >= 12),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gamdir_account_status_events_target_created_idx
  ON public.gamdir_account_status_events (target_user_id, created_at DESC);
ALTER TABLE public.gamdir_account_status_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.gamdir_payout_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  method_type text NOT NULL CHECK (method_type IN ('Wise', 'Bank', 'Airtm')),
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gamdir_payout_methods_user_idx
  ON public.gamdir_payout_methods (user_id);
ALTER TABLE public.gamdir_payout_methods ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gamdir_payouts
  ADD COLUMN IF NOT EXISTS payout_method_id uuid REFERENCES public.gamdir_payout_methods(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payout_method_type_snapshot text,
  ADD COLUMN IF NOT EXISTS payout_method_details_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS request_origin text NOT NULL DEFAULT 'legacy';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'gamdir_payouts_method_type_snapshot_check'
       AND conrelid = 'public.gamdir_payouts'::regclass
  ) THEN
    ALTER TABLE public.gamdir_payouts
      ADD CONSTRAINT gamdir_payouts_method_type_snapshot_check
      CHECK (payout_method_type_snapshot IS NULL OR payout_method_type_snapshot IN ('Wise', 'Bank', 'Airtm'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'gamdir_payouts_request_origin_check'
       AND conrelid = 'public.gamdir_payouts'::regclass
  ) THEN
    ALTER TABLE public.gamdir_payouts
      ADD CONSTRAINT gamdir_payouts_request_origin_check
      CHECK (request_origin IN ('legacy', 'worker_request'));
  END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS gamdir_payouts_user_status_created_idx
  ON public.gamdir_payouts (user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.gamdir_payout_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id uuid NOT NULL REFERENCES public.gamdir_payouts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES public.gamdir_accounts(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('requested', 'approved', 'rejected', 'paid')),
  status_from text,
  status_to text NOT NULL CHECK (status_to IN ('pending', 'approved', 'rejected', 'paid')),
  amount_usd numeric(12,2) NOT NULL CHECK (amount_usd > 0),
  provider_reference text,
  note text NOT NULL CHECK (length(trim(note)) >= 12),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gamdir_payout_events_payout_created_idx
  ON public.gamdir_payout_events (payout_id, created_at DESC);
ALTER TABLE public.gamdir_payout_events ENABLE ROW LEVEL SECURITY;

-- New account, payout, and audit data is only available to the server-side service role.
REVOKE ALL ON TABLE public.gamdir_account_status_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.gamdir_payout_methods FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.gamdir_payout_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_account_status_events TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_payout_methods TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_payout_events TO service_role;

CREATE OR REPLACE FUNCTION public.admin_set_gamdir_account_status(
  p_admin_id uuid,
  p_target_user_id uuid,
  p_status text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_admin_role text;
  v_target_role text;
  v_previous_status text;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_admin_id IS NULL OR p_target_user_id IS NULL OR p_status NOT IN ('active', 'banned')
     OR length(trim(coalesce(p_note, ''))) < 12 THEN
    RAISE EXCEPTION 'account_status_invalid_request' USING ERRCODE = '22023';
  END IF;
  SELECT profile.role INTO v_admin_role
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_admin_id;
  IF v_admin_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_admin_id = p_target_user_id THEN
    RAISE EXCEPTION 'admin_cannot_change_own_status' USING ERRCODE = '42501';
  END IF;

  SELECT account.status INTO v_previous_status
    FROM public.gamdir_accounts AS account
   WHERE account.id = p_target_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found' USING ERRCODE = 'P0002'; END IF;

  SELECT profile.role INTO v_target_role
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_target_user_id;
  IF v_target_role = 'admin' THEN
    RAISE EXCEPTION 'admin_account_protected' USING ERRCODE = '42501';
  END IF;
  IF v_previous_status = p_status THEN
    RAISE EXCEPTION 'account_status_unchanged' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.gamdir_accounts AS account
     SET status = p_status,
         session_version = account.session_version + 1,
         banned_at = CASE WHEN p_status = 'banned' THEN v_now ELSE NULL END,
         banned_by = CASE WHEN p_status = 'banned' THEN p_admin_id ELSE NULL END,
         ban_reason = CASE WHEN p_status = 'banned' THEN trim(p_note) ELSE NULL END
   WHERE account.id = p_target_user_id;

  INSERT INTO public.gamdir_account_status_events
    (target_user_id, actor_user_id, previous_status, new_status, note, created_at)
  VALUES
    (p_target_user_id, p_admin_id, v_previous_status, p_status, trim(p_note), v_now);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_gamdir_account_status(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_gamdir_account_status(uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_gamdir_admin_metrics(p_admin_id uuid)
RETURNS TABLE (
  total_users bigint,
  total_tasks_completed bigint,
  pending_payouts bigint,
  total_paid_out_usd numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT
      (SELECT count(*) FROM public.gamdir_accounts)::bigint,
      (SELECT count(*) FROM public.gamdir_submissions AS submission
        WHERE lower(submission.status) IN ('approved', 'completed'))::bigint,
      (SELECT count(*) FROM public.gamdir_payouts AS payout
        WHERE payout.status IN ('pending', 'approved'))::bigint,
      (SELECT coalesce(sum(payout.amount_usd), 0)::numeric
         FROM public.gamdir_payouts AS payout WHERE payout.status = 'paid');
END;
$$;
REVOKE ALL ON FUNCTION public.get_gamdir_admin_metrics(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_admin_metrics(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_gamdir_admin_users(
  p_admin_id uuid,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  user_id uuid,
  email text,
  display_name text,
  certificate_id text,
  assessment_score smallint,
  wallet_balance_usd numeric,
  status text,
  role text,
  created_at timestamptz,
  ban_reason text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_profiles AS profile
     WHERE profile.id = p_admin_id AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_offset IS NULL OR p_offset < 0 OR p_offset > 1000000
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'admin_user_page_invalid' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH account_page AS (
    SELECT account.id, account.email, account.status, account.created_at, account.ban_reason,
           profile.role, coalesce(profile.wallet_balance_usd, 0)::numeric AS wallet_balance_usd
      FROM public.gamdir_accounts AS account
      LEFT JOIN public.gamdir_profiles AS profile ON profile.id = account.id
     ORDER BY account.created_at DESC, account.id
     LIMIT p_limit OFFSET p_offset
  )
  SELECT account_page.id,
         account_page.email,
         verified_name.holder_name,
         certificate.certificate_id,
         attempt.score,
         account_page.wallet_balance_usd,
         account_page.status,
         account_page.role,
         account_page.created_at,
         account_page.ban_reason
    FROM account_page
    LEFT JOIN LATERAL (
      SELECT verification.holder_name
        FROM public.gamdir_verifications AS verification
       WHERE verification.user_id = account_page.id
         AND verification.status = 'approved'
         AND verification.holder_name IS NOT NULL
       ORDER BY verification.reviewed_at DESC NULLS LAST, verification.submitted_at DESC
       LIMIT 1
    ) AS verified_name ON true
    LEFT JOIN LATERAL (
      SELECT verification.certificate_id
        FROM public.gamdir_verifications AS verification
       WHERE verification.user_id = account_page.id
         AND verification.certificate_id IS NOT NULL
       ORDER BY verification.submitted_at DESC
       LIMIT 1
    ) AS certificate ON true
    LEFT JOIN LATERAL (
      SELECT assessment.score
        FROM public.gamdir_assessment_attempts AS assessment
       WHERE assessment.user_id = account_page.id
       ORDER BY assessment.submitted_at DESC
       LIMIT 1
    ) AS attempt ON true
   ORDER BY account_page.created_at DESC, account_page.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_gamdir_admin_users(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_admin_users(uuid, integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.create_gamdir_payout_request(
  p_user_id uuid,
  p_amount numeric
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_account_status text;
  v_tier integer;
  v_balance numeric;
  v_reserved numeric;
  v_method public.gamdir_payout_methods%ROWTYPE;
  v_payout_id uuid;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_user_id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'payout_amount_invalid' USING ERRCODE = '22023';
  END IF;

  SELECT account.status INTO v_account_status
    FROM public.gamdir_accounts AS account
   WHERE account.id = p_user_id
   FOR UPDATE;
  IF NOT FOUND OR v_account_status <> 'active' THEN
    RAISE EXCEPTION 'payout_account_inactive' USING ERRCODE = '42501';
  END IF;
  SELECT profile.tier_level, coalesce(profile.wallet_balance_usd, 0)::numeric
    INTO v_tier, v_balance
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout_profile_missing' USING ERRCODE = 'P0002'; END IF;
  IF coalesce(v_tier, 0) < 1 THEN RAISE EXCEPTION 'payout_qualification_required' USING ERRCODE = '42501'; END IF;

  SELECT method.* INTO v_method
    FROM public.gamdir_payout_methods AS method
   WHERE method.user_id = p_user_id
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout_method_required' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(v_method.details) IS DISTINCT FROM 'object'
     OR v_method.details ->> 'alg' IS DISTINCT FROM 'A256GCM'
     OR v_method.details ->> 'v' IS DISTINCT FROM '1'
     OR coalesce(length(v_method.details ->> 'ciphertext'), 0) < 1 THEN
    RAISE EXCEPTION 'payout_method_envelope_invalid' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(sum(payout.amount_usd), 0)::numeric INTO v_reserved
    FROM public.gamdir_payouts AS payout
   WHERE payout.user_id = p_user_id AND payout.status IN ('pending', 'approved');
  IF p_amount > v_balance - v_reserved THEN
    RAISE EXCEPTION 'payout_insufficient_available_balance' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.gamdir_payouts (
    user_id, amount_usd, status, payout_method_id, payout_method_type_snapshot,
    payout_method_details_snapshot, request_origin, created_at
  ) VALUES (
    p_user_id, p_amount, 'pending', v_method.id, v_method.method_type,
    v_method.details, 'worker_request', v_now
  ) RETURNING id INTO v_payout_id;

  INSERT INTO public.gamdir_payout_events (
    payout_id, user_id, actor_user_id, event_type, status_from, status_to,
    amount_usd, note, created_at
  ) VALUES (
    v_payout_id, p_user_id, p_user_id, 'requested', NULL, 'pending',
    p_amount, 'Contributor requested withdrawal against available wallet balance.', v_now
  );
  RETURN v_payout_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_gamdir_payout_request(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_gamdir_payout_request(uuid, numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_review_gamdir_payout(
  p_admin_id uuid,
  p_payout_id uuid,
  p_next_status text,
  p_provider_reference text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_admin_role text;
  v_user_id uuid;
  v_current_status text;
  v_amount numeric;
  v_wallet numeric;
  v_now timestamptz := clock_timestamp();
  v_reference text := trim(coalesce(p_provider_reference, ''));
  v_note text := trim(coalesce(p_note, ''));
BEGIN
  SELECT profile.role INTO v_admin_role
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_admin_id;
  IF v_admin_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = '42501';
  END IF;
  IF p_payout_id IS NULL OR p_next_status NOT IN ('approved', 'rejected', 'paid')
     OR length(v_note) < 12 THEN
    RAISE EXCEPTION 'payout_review_invalid_request' USING ERRCODE = '22023';
  END IF;
  IF p_next_status = 'paid' AND length(v_reference) < 4 THEN
    RAISE EXCEPTION 'payout_reference_required' USING ERRCODE = '22023';
  END IF;

  SELECT payout.user_id, payout.status, payout.amount_usd
    INTO v_user_id, v_current_status, v_amount
    FROM public.gamdir_payouts AS payout
   WHERE payout.id = p_payout_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_user_id = p_admin_id THEN RAISE EXCEPTION 'admin_cannot_review_own_payout' USING ERRCODE = '42501'; END IF;
  IF NOT ((v_current_status = 'pending' AND p_next_status IN ('approved', 'rejected'))
       OR (v_current_status = 'approved' AND p_next_status IN ('paid', 'rejected'))) THEN
    RAISE EXCEPTION 'payout_transition_invalid' USING ERRCODE = 'P0001';
  END IF;

  IF p_next_status = 'paid' THEN
    SELECT coalesce(profile.wallet_balance_usd, 0)::numeric INTO v_wallet
      FROM public.gamdir_profiles AS profile
     WHERE profile.id = v_user_id
     FOR UPDATE;
    IF NOT FOUND OR v_wallet < v_amount THEN
      RAISE EXCEPTION 'payout_insufficient_wallet' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.gamdir_profiles AS profile
       SET wallet_balance_usd = profile.wallet_balance_usd - v_amount
     WHERE profile.id = v_user_id;
  END IF;

  UPDATE public.gamdir_payouts AS payout
     SET status = p_next_status,
         reviewed_by = p_admin_id,
         reviewed_at = v_now,
         reviewer_note = v_note,
         provider_reference = CASE WHEN p_next_status = 'paid' THEN v_reference ELSE payout.provider_reference END,
         paid_at = CASE WHEN p_next_status = 'paid' THEN v_now ELSE payout.paid_at END
   WHERE payout.id = p_payout_id;

  INSERT INTO public.gamdir_payout_events (
    payout_id, user_id, actor_user_id, event_type, status_from, status_to,
    amount_usd, provider_reference, note, created_at
  ) VALUES (
    p_payout_id, v_user_id, p_admin_id, p_next_status, v_current_status, p_next_status,
    v_amount, CASE WHEN p_next_status = 'paid' THEN v_reference ELSE NULL END, v_note, v_now
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_review_gamdir_payout(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_gamdir_payout(uuid, uuid, text, text, text) TO service_role;

-- The current 57 generic exercise briefs have no verified client provenance; keep them sample-only.
UPDATE public.gamdir_tasks
   SET is_sample = true
 WHERE is_sample IS DISTINCT FROM true;
