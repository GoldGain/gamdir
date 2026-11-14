-- Additive schema for the Gamdir qualification gate and admin review console.
ALTER TABLE public.gamdir_profiles
  ADD COLUMN IF NOT EXISTS verification_method text,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

ALTER TABLE public.gamdir_verifications
  ADD COLUMN IF NOT EXISTS issuer text;

ALTER TABLE public.gamdir_payouts
  ADD COLUMN IF NOT EXISTS provider_reference text,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.gamdir_accounts(id),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewer_note text;

CREATE TABLE IF NOT EXISTS public.gamdir_assessment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  score smallint NOT NULL CHECK (score >= 0 AND score <= 10),
  passed boolean NOT NULL,
  answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  assessment_version text NOT NULL,
  cooldown_until timestamptz,
  reviewer_note text,
  reviewed_by uuid REFERENCES public.gamdir_accounts(id),
  reviewed_at timestamptz,
  submitted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gamdir_assessment_attempts_user_submitted_idx
  ON public.gamdir_assessment_attempts (user_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_verifications_status_submitted_idx
  ON public.gamdir_verifications (status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_payouts_status_created_idx
  ON public.gamdir_payouts (status, created_at DESC);

ALTER TABLE public.gamdir_assessment_attempts ENABLE ROW LEVEL SECURITY;
