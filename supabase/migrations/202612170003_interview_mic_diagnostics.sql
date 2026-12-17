-- Voice interview: service-role-only microphone diagnostics.
-- Records which capture path the browser used (device label, AudioContext
-- state, recorder mime type, peak level, bytes) when an answer was recorded
-- or rejected for having no speech. Never stores audio or device IDs.
BEGIN;

CREATE TABLE IF NOT EXISTS public.gamdir_interview_mic_diagnostics (
  id bigserial PRIMARY KEY,
  interview_id uuid NOT NULL REFERENCES public.gamdir_voice_interviews(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN (
    'mic_requested','mic_acquired','mic_failed','mic_device_changed','room_connected','room_failed',
    'recording_started','recording_stopped','no_speech','answer_accepted','answer_error'
  )),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS gamdir_interview_mic_diagnostics_interview_idx ON public.gamdir_interview_mic_diagnostics(interview_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_interview_mic_diagnostics_created_idx ON public.gamdir_interview_mic_diagnostics(created_at DESC);

ALTER TABLE public.gamdir_interview_mic_diagnostics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gamdir_interview_mic_diagnostics FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.gamdir_interview_mic_diagnostics TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.gamdir_interview_mic_diagnostics_id_seq TO service_role;

COMMIT;
