-- Additive, independent media diagnostics only. No task/assets/admin controls are changed.
CREATE TABLE IF NOT EXISTS public.gamdir_task_media_errors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.gamdir_task_assignments(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.gamdir_tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  media_kind text NOT NULL CHECK (media_kind IN ('image', 'audio', 'video')),
  error_code text NOT NULL CHECK (error_code IN ('missing_source', 'load_failed', 'load_timeout', 'decode_failed', 'playback_failed')),
  attempts integer NOT NULL CHECK (attempts BETWEEN 0 AND 3),
  media_url text CHECK (media_url IS NULL OR length(media_url) <= 2048),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_reported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (assignment_id, media_kind, error_code)
);
CREATE INDEX IF NOT EXISTS gamdir_task_media_errors_recent_idx
  ON public.gamdir_task_media_errors (last_reported_at DESC);
ALTER TABLE public.gamdir_task_media_errors ENABLE ROW LEVEL SECURITY;
-- Gamdir sessions are server-authenticated; no direct browser reads/writes are permitted.
REVOKE ALL ON TABLE public.gamdir_task_media_errors FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.gamdir_task_media_errors TO service_role;
