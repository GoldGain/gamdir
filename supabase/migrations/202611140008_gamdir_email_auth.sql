ALTER TABLE public.gamdir_accounts
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'gamdir_accounts_session_version_nonnegative'
       AND conrelid = 'public.gamdir_accounts'::regclass
  ) THEN
    ALTER TABLE public.gamdir_accounts
      ADD CONSTRAINT gamdir_accounts_session_version_nonnegative CHECK (session_version >= 0);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.gamdir_auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  token_type text NOT NULL CHECK (token_type IN ('email_confirmation', 'password_reset')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS gamdir_auth_tokens_user_type_created_idx
  ON public.gamdir_auth_tokens (user_id, token_type, created_at DESC);
ALTER TABLE public.gamdir_auth_tokens ENABLE ROW LEVEL SECURITY;

-- Create hashed, expiring one-use credentials. Rate-limit each account and token purpose.
CREATE OR REPLACE FUNCTION public.create_gamdir_auth_token(
  p_user_id uuid,
  p_token_hash text,
  p_token_type text
)
RETURNS TABLE (expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email_verified_at timestamptz;
  v_now timestamptz := clock_timestamp();
  v_expiration timestamptz;
BEGIN
  IF p_user_id IS NULL OR p_token_type NOT IN ('email_confirmation', 'password_reset')
     OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'auth_token_invalid_request' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_token_type, 0));
  SELECT account.email_verified_at INTO v_email_verified_at
    FROM public.gamdir_accounts AS account
   WHERE account.id = p_user_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'auth_account_unavailable' USING ERRCODE = 'P0002'; END IF;
  IF p_token_type = 'email_confirmation' AND v_email_verified_at IS NOT NULL THEN
    RAISE EXCEPTION 'auth_email_already_verified' USING ERRCODE = 'P0001';
  END IF;
  IF p_token_type = 'password_reset' AND v_email_verified_at IS NULL THEN
    RAISE EXCEPTION 'auth_account_unavailable' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.gamdir_auth_tokens AS recent
     WHERE recent.user_id = p_user_id
       AND recent.token_type = p_token_type
       AND recent.created_at > v_now - interval '60 seconds'
  ) THEN
    RAISE EXCEPTION 'auth_token_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.gamdir_auth_tokens AS prior
     SET used_at = v_now
   WHERE prior.user_id = p_user_id
     AND prior.token_type = p_token_type
     AND prior.used_at IS NULL;

  v_expiration := v_now + CASE WHEN p_token_type = 'email_confirmation'
                               THEN interval '24 hours'
                               ELSE interval '1 hour' END;
  INSERT INTO public.gamdir_auth_tokens (user_id, token_type, token_hash, created_at, expires_at)
  VALUES (p_user_id, p_token_type, p_token_hash, v_now, v_expiration);
  RETURN QUERY SELECT v_expiration;
END;
$$;
REVOKE ALL ON FUNCTION public.create_gamdir_auth_token(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_gamdir_auth_token(uuid, text, text) TO service_role;

-- Read-only link validation; GET requests never consume a token.
CREATE OR REPLACE FUNCTION public.check_gamdir_auth_token(
  p_token_hash text,
  p_token_type text
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$'
      OR p_token_type NOT IN ('email_confirmation', 'password_reset') THEN false
    ELSE EXISTS (
      SELECT 1
        FROM public.gamdir_auth_tokens AS auth_token
        JOIN public.gamdir_accounts AS account ON account.id = auth_token.user_id
       WHERE auth_token.token_hash = p_token_hash
         AND auth_token.token_type = p_token_type
         AND auth_token.used_at IS NULL
         AND auth_token.expires_at > now()
         AND ((p_token_type = 'email_confirmation' AND account.email_verified_at IS NULL)
           OR (p_token_type = 'password_reset' AND account.email_verified_at IS NOT NULL))
    )
  END;
$$;
REVOKE ALL ON FUNCTION public.check_gamdir_auth_token(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_gamdir_auth_token(text, text) TO service_role;

-- Consume the confirmation token and mark the account verified as one transaction.
CREATE OR REPLACE FUNCTION public.consume_gamdir_email_confirmation(p_token_hash text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_verified_at timestamptz;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'auth_token_invalid_or_expired' USING ERRCODE = 'P0001';
  END IF;
  SELECT auth_token.user_id INTO v_user_id
    FROM public.gamdir_auth_tokens AS auth_token
   WHERE auth_token.token_hash = p_token_hash
     AND auth_token.token_type = 'email_confirmation';
  IF NOT FOUND THEN RAISE EXCEPTION 'auth_token_invalid_or_expired' USING ERRCODE = 'P0001'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':email_confirmation', 0));
  SELECT account.email_verified_at INTO v_verified_at
    FROM public.gamdir_accounts AS account
   WHERE account.id = v_user_id
   FOR UPDATE;
  IF NOT FOUND OR v_verified_at IS NOT NULL THEN RAISE EXCEPTION 'auth_token_invalid_or_expired' USING ERRCODE = 'P0001'; END IF;

  PERFORM 1
    FROM public.gamdir_auth_tokens AS auth_token
   WHERE auth_token.token_hash = p_token_hash
     AND auth_token.token_type = 'email_confirmation'
     AND auth_token.user_id = v_user_id
     AND auth_token.used_at IS NULL
     AND auth_token.expires_at > v_now
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'auth_token_invalid_or_expired' USING ERRCODE = 'P0001'; END IF;

  UPDATE public.gamdir_auth_tokens
     SET used_at = v_now
   WHERE user_id = v_user_id AND token_type = 'email_confirmation' AND used_at IS NULL;
  UPDATE public.gamdir_accounts
     SET email_verified_at = v_now
   WHERE id = v_user_id;
  RETURN v_user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_gamdir_email_confirmation(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_gamdir_email_confirmation(text) TO service_role;

-- Reset credentials atomically, consume all reset links, and revoke every prior session.
CREATE OR REPLACE FUNCTION public.complete_gamdir_password_reset(
  p_token_hash text,
  p_password_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_email_verified_at timestamptz;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$'
     OR p_password_hash IS NULL OR p_password_hash !~ '^[0-9a-f]{32}:[0-9a-f]{128}$' THEN
    RAISE EXCEPTION 'auth_token_invalid_or_expired' USING ERRCODE = 'P0001';
  END IF;
  SELECT auth_token.user_id INTO v_user_id
    FROM public.gamdir_auth_tokens AS auth_token
   WHERE auth_token.token_hash = p_token_hash
     AND auth_token.token_type = 'password_reset';
  IF NOT FOUND THEN RAISE EXCEPTION 'auth_token_invalid_or_expired' USING ERRCODE = 'P0001'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':password_reset', 0));
  SELECT account.email_verified_at INTO v_email_verified_at
    FROM public.gamdir_accounts AS account
   WHERE account.id = v_user_id
   FOR UPDATE;
  IF NOT FOUND OR v_email_verified_at IS NULL THEN RAISE EXCEPTION 'auth_token_invalid_or_expired' USING ERRCODE = 'P0001'; END IF;

  PERFORM 1
    FROM public.gamdir_auth_tokens AS auth_token
   WHERE auth_token.token_hash = p_token_hash
     AND auth_token.token_type = 'password_reset'
     AND auth_token.user_id = v_user_id
     AND auth_token.used_at IS NULL
     AND auth_token.expires_at > v_now
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'auth_token_invalid_or_expired' USING ERRCODE = 'P0001'; END IF;

  UPDATE public.gamdir_accounts
     SET password_hash = p_password_hash,
         session_version = session_version + 1
   WHERE id = v_user_id;
  UPDATE public.gamdir_auth_tokens
     SET used_at = v_now
   WHERE user_id = v_user_id AND token_type = 'password_reset' AND used_at IS NULL;
  RETURN v_user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_gamdir_password_reset(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_gamdir_password_reset(text, text) TO service_role;
