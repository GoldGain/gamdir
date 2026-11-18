CREATE OR REPLACE FUNCTION public.get_gamdir_payout_summary(p_user_id uuid)
RETURNS TABLE (
  wallet_balance_usd numeric,
  reserved_usd numeric,
  available_usd numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_account_status text;
  v_balance numeric;
  v_reserved numeric;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'payout_summary_invalid_user' USING ERRCODE = '22023';
  END IF;
  SELECT account.status INTO v_account_status
    FROM public.gamdir_accounts AS account
   WHERE account.id = p_user_id;
  IF NOT FOUND OR v_account_status <> 'active' THEN
    RAISE EXCEPTION 'payout_account_inactive' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(profile.wallet_balance_usd, 0)::numeric INTO v_balance
    FROM public.gamdir_profiles AS profile
   WHERE profile.id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout_profile_missing' USING ERRCODE = 'P0002'; END IF;
  SELECT coalesce(sum(payout.amount_usd), 0)::numeric INTO v_reserved
    FROM public.gamdir_payouts AS payout
   WHERE payout.user_id = p_user_id AND payout.status IN ('pending', 'approved');
  RETURN QUERY SELECT v_balance, v_reserved, greatest(v_balance - v_reserved, 0)::numeric;
END;
$$;
REVOKE ALL ON FUNCTION public.get_gamdir_payout_summary(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gamdir_payout_summary(uuid) TO service_role;
