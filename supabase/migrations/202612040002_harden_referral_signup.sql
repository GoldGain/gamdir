-- Referral attribution hardening: optional signup codes remain non-blocking,
-- while only active worker accounts can create reward-eligible referrals.
CREATE OR REPLACE FUNCTION public.record_gamdir_referral_signup(p_code text, p_referred_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $function$
DECLARE
  v_code text := upper(trim(coalesce(p_code, '')));
  v_referrer uuid;
BEGIN
  IF v_code = '' OR p_referred_user_id IS NULL THEN RETURN NULL; END IF;
  SELECT user_id INTO v_referrer
  FROM public.gamdir_referral_codes
  WHERE code = v_code;
  IF v_referrer IS NULL OR v_referrer = p_referred_user_id THEN RETURN NULL; END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.gamdir_accounts a
    JOIN public.gamdir_profiles p ON p.id = a.id
    WHERE a.id = v_referrer AND a.status = 'active' AND p.role = 'worker'
  ) THEN RETURN NULL; END IF;
  IF EXISTS (SELECT 1 FROM public.gamdir_referrals WHERE referred_user_id = p_referred_user_id) THEN RETURN NULL; END IF;
  INSERT INTO public.gamdir_referrals (code, referrer_user_id, referred_user_id)
  VALUES (v_code, v_referrer, p_referred_user_id)
  ON CONFLICT (referred_user_id) DO NOTHING;
  RETURN p_referred_user_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.record_gamdir_referral_signup(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_gamdir_referral_signup(text, uuid) TO service_role;
