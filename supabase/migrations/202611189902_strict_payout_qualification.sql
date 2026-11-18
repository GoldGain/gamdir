-- Preserve the audited payout request flow, but require the current document and
-- assessment qualification in addition to the existing tier requirement.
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
  IF coalesce(v_tier, 0) < 1 OR public.gamdir_qualification_is_complete(p_user_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'payout_qualification_required' USING ERRCODE = '42501';
  END IF;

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
