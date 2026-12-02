-- Keep the cleaner invocation token in Supabase Vault and expose only a digest
-- to a service-role-only validator. The token itself is generated in Postgres,
-- never returned to a client, and never embedded in cron SQL.
CREATE SCHEMA IF NOT EXISTS gamdir_private;
REVOKE ALL ON SCHEMA gamdir_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS gamdir_private.voice_cleanup_invocation_secret (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  token_digest bytea NOT NULL CHECK (octet_length(token_digest) = 32),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE gamdir_private.voice_cleanup_invocation_secret ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE gamdir_private.voice_cleanup_invocation_secret FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_cleanup_authorize(p_candidate text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, gamdir_private, extensions, pg_temp
AS $$
  SELECT coalesce(
    p_candidate ~ '^[0-9a-f]{96}$'
    AND EXISTS (
      SELECT 1
        FROM gamdir_private.voice_cleanup_invocation_secret AS secret
       WHERE secret.id = 1
         AND secret.token_digest = extensions.digest(pg_catalog.convert_to(p_candidate, 'UTF8'), 'sha256')
    ),
    false
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_cleanup_authorize(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_cleanup_authorize(text) TO service_role;

-- This owner-only initializer generates 384 bits of entropy inside Postgres,
-- saves the bearer value encrypted in Vault, and stores only its SHA-256 digest.
CREATE OR REPLACE FUNCTION public.gamdir_voice_initialize_cleanup_secret()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, gamdir_private, vault, extensions, pg_temp
AS $$
DECLARE
  v_secret text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
     WHERE name = 'gamdir_voice_cleanup_invocation_secret'
  ) THEN
    RAISE EXCEPTION 'voice_cleanup_secret_already_initialized';
  END IF;

  v_secret := encode(extensions.gen_random_bytes(48), 'hex');
  PERFORM vault.create_secret(
    v_secret,
    'gamdir_voice_cleanup_invocation_secret',
    'High-entropy bearer for the Gamdir voice-cleaner cron invocation.'
  );

  INSERT INTO gamdir_private.voice_cleanup_invocation_secret(id, token_digest)
  VALUES (1, extensions.digest(pg_catalog.convert_to(v_secret, 'UTF8'), 'sha256'))
  ON CONFLICT (id) DO UPDATE
    SET token_digest = EXCLUDED.token_digest,
        updated_at = clock_timestamp();
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_initialize_cleanup_secret() FROM PUBLIC, anon, authenticated, service_role;
