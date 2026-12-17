-- TEST ONLY. The node:test runner opens one transaction, installs the real RPCs,
-- runs the regression, and rolls everything back (including newly created roles).
-- Refuse an application database: never drop, truncate, or reuse production tables.
DO $$
BEGIN
  IF to_regclass('public.gamdir_accounts') IS NOT NULL
     OR to_regclass('public.gamdir_profiles') IS NOT NULL
     OR to_regclass('public.gamdir_voice_interviews') IS NOT NULL
     OR to_regclass('storage.objects') IS NOT NULL THEN
    RAISE EXCEPTION 'interview tests require an empty disposable database';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END;
$$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, public boolean NOT NULL DEFAULT false);
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL REFERENCES storage.buckets(id), name text NOT NULL,
  UNIQUE(bucket_id, name)
);
INSERT INTO storage.buckets(id, public) VALUES ('gamdir-qualification-documents', false), ('wrong-public-bucket', true);
CREATE TABLE public.gamdir_accounts (
  id uuid PRIMARY KEY, email text, status text NOT NULL DEFAULT 'active',
  email_verified_at timestamptz DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.gamdir_profiles (
  id uuid PRIMARY KEY REFERENCES public.gamdir_accounts(id), role text NOT NULL DEFAULT 'worker',
  tier_level integer NOT NULL DEFAULT 0, voice_interview_exempt boolean NOT NULL DEFAULT false
);
CREATE TABLE public.gamdir_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id),
  certificate_id text, issuer text, holder_name text, holder_attested boolean, holder_attested_at timestamptz,
  evidence_url text, tier_awarded integer, status text NOT NULL DEFAULT 'pending', reviewer_note text,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(), reviewed_by uuid REFERENCES public.gamdir_profiles(id),
  reviewed_at timestamptz, certificate_file_path text, resume_file_path text
);
CREATE TABLE public.gamdir_assessment_attempts (user_id uuid, review_status text);
-- The original table's constraints and partial unique index matter: an interview
-- cannot have two open attempts, and numeric(4,1) must not round a raw 79.99 to 80.
CREATE TABLE public.gamdir_voice_interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','pending_review','approved','rejected','expired')),
  attempt_number integer NOT NULL DEFAULT 1 CHECK (attempt_number BETWEEN 1 AND 50),
  room_name text NOT NULL UNIQUE, questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  answers jsonb NOT NULL DEFAULT '[]'::jsonb, current_index integer NOT NULL DEFAULT 0 CHECK (current_index BETWEEN 0 AND 5),
  overall_score numeric(4,1) CHECK (overall_score IS NULL OR (overall_score >= 0 AND overall_score <= 100)),
  recommendation text CHECK (recommendation IS NULL OR recommendation IN ('approve','reject')),
  summary text, started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_activity_at timestamptz NOT NULL DEFAULT clock_timestamp(), completed_at timestamptz,
  reviewed_by uuid REFERENCES public.gamdir_profiles(id), reviewed_at timestamptz, rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  auto_approved boolean NOT NULL DEFAULT false, final_question text, final_transcript text,
  final_answer text, final_audio_path text, audio_delete_after timestamptz,
  CHECK (jsonb_typeof(questions) = 'array'), CHECK (jsonb_typeof(answers) = 'array')
);
CREATE UNIQUE INDEX gamdir_voice_interviews_one_open_per_user
  ON public.gamdir_voice_interviews(user_id) WHERE status IN ('in_progress','pending_review');
ALTER TABLE public.gamdir_voice_interviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gamdir_voice_interviews FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gamdir_voice_interviews TO service_role;

CREATE FUNCTION pg_temp.ir_id(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
$$;
CREATE FUNCTION pg_temp.ir_assert(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERTION FAILED: %', label; END IF;
END;
$$;
CREATE FUNCTION pg_temp.ir_expect_error(statement text, expected_state text, expected_message text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual_state text; actual_message text;
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS actual_state = RETURNED_SQLSTATE, actual_message = MESSAGE_TEXT;
  END;
  IF actual_state IS DISTINCT FROM expected_state OR position(expected_message IN coalesce(actual_message, '')) = 0 THEN
    RAISE EXCEPTION 'Expected % / %, got % / % for %', expected_state, expected_message, actual_state, actual_message, statement;
  END IF;
END;
$$;
-- A seed helper only constructs historical rows. Boundary-score tests instead
-- call the real start, five record-answer calls, and final-completion functions.
CREATE FUNCTION pg_temp.ir_seed(worker integer, score numeric, state text DEFAULT 'pending_review',
  attempt integer DEFAULT 1, at_time timestamptz DEFAULT clock_timestamp())
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE new_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.gamdir_voice_interviews(id,user_id,status,attempt_number,room_name,answers,current_index,
    overall_score,created_at,completed_at,final_transcript,recommendation)
  SELECT new_id,pg_temp.ir_id(worker),state,attempt,'gamdir_interview_' || new_id,
    jsonb_agg(jsonb_build_object('index',n,'score',score)),5,score,at_time,
    CASE WHEN state = 'in_progress' THEN NULL ELSE at_time + interval '1 minute' END,
    CASE WHEN state = 'in_progress' THEN NULL ELSE 'historical final answer' END,
    CASE WHEN score >= 80 THEN 'approve' ELSE 'reject' END
  FROM generate_series(0,4) n;
  RETURN new_id;
END;
$$;
INSERT INTO public.gamdir_accounts(id,email,status)
SELECT pg_temp.ir_id(n),'worker-' || n || '@fixture.invalid',CASE WHEN n IN (2,11) THEN 'banned' ELSE 'active' END
FROM generate_series(1,35) n;
INSERT INTO public.gamdir_profiles(id,role,voice_interview_exempt)
SELECT pg_temp.ir_id(n),CASE WHEN n IN (1,2) THEN 'admin' WHEN n = 12 THEN 'contributor' ELSE 'worker' END,n = 13
FROM generate_series(1,35) n;
-- Identity fallback is allowed to be null; email must come from the account.
UPDATE public.gamdir_accounts SET email = 'no-name@fixture.invalid' WHERE id = pg_temp.ir_id(10);

-- These approvals predate the migration: only automatic sub-80/null scores are
-- revoked. Genuine manual decisions, >=80 automatic passes and exemptions stay.
SELECT pg_temp.ir_seed(18,45,'approved',1,'2026-12-01 00:00:00+00');
SELECT pg_temp.ir_seed(17,NULL,'approved',1,'2026-12-01 00:00:00+00');
SELECT pg_temp.ir_seed(16,85,'approved',1,'2026-12-01 00:00:00+00');
SELECT pg_temp.ir_seed(15,50,'approved',1,'2026-12-01 00:00:00+00');
SELECT pg_temp.ir_seed(13,50,'approved',1,'2026-12-01 00:00:00+00');
UPDATE public.gamdir_voice_interviews SET auto_approved = true, reviewed_at = '2026-12-01 00:02:00+00'
WHERE user_id IN (pg_temp.ir_id(13),pg_temp.ir_id(16),pg_temp.ir_id(17),pg_temp.ir_id(18));
UPDATE public.gamdir_voice_interviews SET reviewed_by = pg_temp.ir_id(1), reviewed_at = '2026-12-01 00:02:00+00'
WHERE user_id = pg_temp.ir_id(15);
