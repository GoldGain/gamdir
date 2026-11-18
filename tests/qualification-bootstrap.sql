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
