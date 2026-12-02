-- LOCAL, EMPTY TEST DATABASE ONLY. This creates synthetic records and rolls them back.
-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/payout-qualification.sql.
\set ON_ERROR_STOP on
-- Local test fixture only. Never run against production.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.gamdir_accounts (id uuid primary key, email text, password_hash text, status text not null default 'active');
CREATE TABLE public.gamdir_profiles (id uuid primary key references public.gamdir_accounts(id), email text, role text not null default 'worker', tier_level integer not null default 0, verification_method text, verified_at timestamptz);
CREATE TABLE public.gamdir_verifications (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.gamdir_accounts(id), resume_url text, certificate_id text, tier_awarded integer, status text not null default 'pending', reviewer_note text, submitted_at timestamptz not null default now(), issuer text, holder_name text, evidence_url text, reviewed_by uuid references public.gamdir_accounts(id), reviewed_at timestamptz, holder_attested boolean not null default false, holder_attested_at timestamptz);
CREATE TABLE public.gamdir_assessment_challenges (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.gamdir_accounts(id), question_ids text[] not null, assessment_version text not null, status text not null default 'open', created_at timestamptz not null default now(), expires_at timestamptz not null, submitted_at timestamptz);
CREATE TABLE public.gamdir_assessment_attempts (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.gamdir_accounts(id), score smallint not null, passed boolean not null, answers jsonb not null default '[]', assessment_version text not null, cooldown_until timestamptz, reviewer_note text, reviewed_by uuid references public.gamdir_accounts(id), reviewed_at timestamptz, submitted_at timestamptz not null default now(), review_status text not null default 'not_required', question_ids text[], challenge_id uuid references public.gamdir_assessment_challenges(id));
CREATE TABLE public.gamdir_assessment_reviews (id uuid primary key default gen_random_uuid(), attempt_id uuid not null unique references public.gamdir_assessment_attempts(id), reviewer_id uuid not null references public.gamdir_accounts(id), decision text not null, note text not null, created_at timestamptz not null default now());


-- Minimal pre-existing payout schema; the real payout and qualification migrations
-- below are applied in their normal order.
ALTER TABLE public.gamdir_profiles ADD COLUMN wallet_balance_usd numeric(12,2) NOT NULL DEFAULT 0;
CREATE TABLE public.gamdir_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id),
  amount_usd numeric(12,2) NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gamdir_tasks (is_sample boolean);
\ir ../supabase/migrations/202611180001_admin_management_and_payouts.sql
\ir ../supabase/migrations/202611180002_worker_payout_summary.sql
\ir ../supabase/migrations/202611189901_strict_worker_qualification.sql
\ir ../supabase/migrations/202611189902_strict_payout_qualification.sql
\ir ../supabase/migrations/202612020004_assessment_auto_approval.sql

BEGIN;
CREATE FUNCTION pg_temp.expect_payout_error(p_user uuid, p_amount numeric, expected text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    PERFORM public.create_gamdir_payout_request(p_user, p_amount);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM IS DISTINCT FROM expected THEN
      RAISE EXCEPTION 'Expected %, got % (SQLSTATE %)', expected, SQLERRM, SQLSTATE;
    END IF;
    IF expected = 'payout_qualification_required' AND SQLSTATE <> '42501' THEN
      RAISE EXCEPTION 'Wrong qualification error SQLSTATE: %', SQLSTATE;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected %, but payout was accepted', expected;
END;
$$;

DO $$
DECLARE
  w uuid := '10000000-0000-0000-0000-000000000001';
  a uuid := '10000000-0000-0000-0000-000000000002';
  cert text := '10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/certificate.pdf';
  resume text := '10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/resume.pdf';
  old_envelope jsonb := '{"alg":"A256GCM","v":1,"ciphertext":"synthetic-old"}';
  new_envelope jsonb := '{"alg":"A256GCM","v":1,"ciphertext":"synthetic-new"}';
  qs text[] := ARRAY['q01','q02','q03','q04','q05','q06','q07','q08','q09','q10'];
  answers jsonb;
  d uuid;
  c uuid;
  att uuid;
  tier integer;
  v_payout_id uuid;
  v_payout_id2 uuid;
  summary record;
BEGIN
  INSERT INTO public.gamdir_accounts(id,email,password_hash,status) VALUES
    (w,'payout-worker@example.test','fixture','active'),(a,'payout-admin@example.test','fixture','active');
  INSERT INTO public.gamdir_profiles(id,email,role,tier_level,wallet_balance_usd) VALUES
    (w,'payout-worker@example.test','worker',1,100),(a,'payout-admin@example.test','admin',0,0);
  -- Method management and summary access do not require qualification.
  INSERT INTO public.gamdir_payout_methods(user_id,method_type,details) VALUES (w,'Wise',old_envelope);
  SELECT * INTO summary FROM public.get_gamdir_payout_summary(w);
  IF summary.wallet_balance_usd <> 100 OR summary.available_usd <> 100 THEN RAISE EXCEPTION 'Unqualified balance unavailable'; END IF;
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_qualification_required');
  PERFORM pg_temp.expect_payout_error(w, 0, 'payout_amount_invalid');
  UPDATE public.gamdir_accounts SET status='banned' WHERE id=w;
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_account_inactive');
  UPDATE public.gamdir_accounts SET status='active' WHERE id=w;

  INSERT INTO storage.objects(bucket_id,name) VALUES ('gamdir-qualification-documents',cert),('gamdir-qualification-documents',resume);
  d := public.submit_gamdir_verification_v2(w,'PAYOUT-TEST','Certalyx','Synthetic Worker',true,NULL,cert,resume);
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_qualification_required'); -- pending documents
  PERFORM public.review_gamdir_certificate(d,a,'approved','Identity source: synthetic review for testing only',true);
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_qualification_required'); -- no assessment
  SELECT challenge_id INTO c FROM public.start_gamdir_assessment(w,qs,'2026-11-v3');
  SELECT jsonb_agg(jsonb_build_object('question_id',q, 'value','fixture') ORDER BY ord) INTO answers FROM unnest(qs) WITH ORDINALITY AS item(q,ord);
  SELECT attempt_id INTO att FROM public.submit_gamdir_assessment_v2(w,c,8::smallint,answers,qs,'2026-11-v3');
  IF NOT public.gamdir_qualification_is_complete(w) THEN RAISE EXCEPTION 'Automatic 8/10 pass did not qualify worker'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_assessment_attempts WHERE id=att AND review_status='approved' AND reviewed_at IS NOT NULL AND reviewed_by IS NULL) THEN
    RAISE EXCEPTION 'Automatic assessment approval is missing its system timestamp or has a human reviewer';
  END IF;
  SELECT tier_level INTO tier FROM public.gamdir_profiles WHERE id=w;
  IF tier < 1 THEN RAISE EXCEPTION 'Automatic pass did not raise worker to Tier 1'; END IF;
  BEGIN
    PERFORM public.create_gamdir_payout_request(w,10);
    RAISE EXCEPTION 'automatic_qualification_probe_completed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'automatic_qualification_probe_completed' THEN RAISE; END IF;
  END;

  UPDATE public.gamdir_profiles SET tier_level=0 WHERE id=w;
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_qualification_required'); -- strict check does not replace tier
  UPDATE public.gamdir_profiles SET tier_level=1 WHERE id=w;
  DELETE FROM storage.objects WHERE bucket_id='gamdir-qualification-documents' AND name=resume;
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_qualification_required'); -- revoked/missing stored file
  INSERT INTO storage.objects(bucket_id,name) VALUES ('gamdir-qualification-documents',resume);
  UPDATE public.gamdir_assessment_attempts SET review_status='not_required' WHERE id=att;
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_qualification_required');
  UPDATE public.gamdir_assessment_attempts SET review_status='approved' WHERE id=att;
  UPDATE public.gamdir_accounts SET status='banned' WHERE id=w;
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_account_inactive');
  UPDATE public.gamdir_accounts SET status='active' WHERE id=w;

  DELETE FROM public.gamdir_payout_methods WHERE user_id=w;
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_method_required');
  INSERT INTO public.gamdir_payout_methods(user_id,method_type,details) VALUES (w,'Wise','{"alg":"plaintext"}');
  PERFORM pg_temp.expect_payout_error(w, 10, 'payout_method_envelope_invalid');
  UPDATE public.gamdir_payout_methods SET details=old_envelope WHERE user_id=w;
  IF EXISTS (SELECT 1 FROM public.gamdir_payouts WHERE user_id=w) THEN RAISE EXCEPTION 'Rejected request created a payout'; END IF;

  v_payout_id := public.create_gamdir_payout_request(w, 40);
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_payouts p JOIN public.gamdir_payout_methods m ON m.id=p.payout_method_id
      WHERE p.id=v_payout_id AND p.status='pending' AND p.amount_usd=40 AND p.request_origin='worker_request'
        AND p.payout_method_type_snapshot='Wise' AND p.payout_method_details_snapshot=old_envelope) THEN
    RAISE EXCEPTION 'Payout snapshot was not preserved';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_payout_events e WHERE e.payout_id=v_payout_id AND e.user_id=w
      AND e.actor_user_id=w AND e.event_type='requested' AND e.status_from IS NULL AND e.status_to='pending' AND e.amount_usd=40) THEN
    RAISE EXCEPTION 'Requested audit event missing';
  END IF;
  UPDATE public.gamdir_payout_methods SET details=new_envelope WHERE user_id=w;
  IF NOT EXISTS (SELECT 1 FROM public.gamdir_payouts WHERE id=v_payout_id AND payout_method_details_snapshot=old_envelope) THEN
    RAISE EXCEPTION 'Snapshot changed with the payout method';
  END IF;
  SELECT * INTO summary FROM public.get_gamdir_payout_summary(w);
  IF summary.wallet_balance_usd <> 100 OR summary.reserved_usd <> 40 OR summary.available_usd <> 60 THEN
    RAISE EXCEPTION 'Request debited balance or reservation is wrong';
  END IF;
  PERFORM pg_temp.expect_payout_error(w, 60.01, 'payout_insufficient_available_balance');
  UPDATE public.gamdir_payouts SET status='approved' WHERE id=v_payout_id;
  v_payout_id2 := public.create_gamdir_payout_request(w, 60);
  PERFORM pg_temp.expect_payout_error(w, 0.01, 'payout_insufficient_available_balance');
  SELECT * INTO summary FROM public.get_gamdir_payout_summary(w);
  IF summary.wallet_balance_usd <> 100 OR summary.reserved_usd <> 100 OR summary.available_usd <> 0 THEN
    RAISE EXCEPTION 'Approved and pending reservations not both counted';
  END IF;
  IF (SELECT count(*) FROM public.gamdir_payout_events WHERE user_id=w) <> 2 OR
     NOT EXISTS (SELECT 1 FROM public.gamdir_payouts WHERE id=v_payout_id2 AND payout_method_details_snapshot=new_envelope) THEN
    RAISE EXCEPTION 'Unexpected audit count or second snapshot';
  END IF;
  IF has_function_privilege('anon','public.create_gamdir_payout_request(uuid,numeric)','EXECUTE') OR
     has_function_privilege('authenticated','public.create_gamdir_payout_request(uuid,numeric)','EXECUTE') OR
     NOT has_function_privilege('service_role','public.create_gamdir_payout_request(uuid,numeric)','EXECUTE') THEN
    RAISE EXCEPTION 'Payout function permissions changed';
  END IF;
  RAISE NOTICE 'PASS: strict payout qualification, account, snapshots, audit, reservations, and grants';
END;
$$;
ROLLBACK;
