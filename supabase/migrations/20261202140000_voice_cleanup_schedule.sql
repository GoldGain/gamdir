-- Run the Gamdir voice cleanup worker once per minute, sourcing credentials
-- from Vault at execution time. No secret value is stored in this migration or
-- in cron.job.command. The worker's endpoint, JWT gateway key, and custom bearer
-- are all validated before the schedule is created.
DO $migration$
DECLARE
  v_secret_count integer;
BEGIN
  SELECT count(*)
    INTO v_secret_count
    FROM vault.decrypted_secrets
   WHERE name IN (
     'gamdir_voice_project_url',
     'gamdir_voice_gateway_anon_key',
     'gamdir_voice_cleanup_invocation_secret'
   );

  IF v_secret_count <> 3 THEN
    RAISE EXCEPTION 'gamdir_voice_cleaner_vault_configuration_incomplete';
  END IF;

  -- Make this migration safe to reapply without leaving duplicate schedules.
  PERFORM cron.unschedule(jobid)
    FROM cron.job
   WHERE jobname = 'gamdir-voice-cleaner-every-minute';

  PERFORM cron.schedule(
    'gamdir-voice-cleaner-every-minute',
    '* * * * *',
    $cron$
      SELECT net.http_post(
        url := (
          SELECT decrypted_secret
            FROM vault.decrypted_secrets
           WHERE name = 'gamdir_voice_project_url'
        ) || '/functions/v1/voice-cleaner',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'apikey', (
            SELECT decrypted_secret
              FROM vault.decrypted_secrets
             WHERE name = 'gamdir_voice_gateway_anon_key'
          ),
          'Authorization', 'Bearer ' || (
            SELECT decrypted_secret
              FROM vault.decrypted_secrets
             WHERE name = 'gamdir_voice_gateway_anon_key'
          ),
          'x-voice-cleanup-secret', (
            SELECT decrypted_secret
              FROM vault.decrypted_secrets
             WHERE name = 'gamdir_voice_cleanup_invocation_secret'
          )
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      );
    $cron$
  );
END
$migration$;
