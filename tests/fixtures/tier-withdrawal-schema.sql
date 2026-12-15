-- LOCAL EMPTY DATABASE ONLY. Load after admin-task-controls-schema.sql.
-- The production baseline has integer tiers; smallint here also verifies the
-- new admin read model explicitly returns the promised integer type.
ALTER TABLE public.gamdir_profiles ADD COLUMN tier_level integer NOT NULL DEFAULT 1;
ALTER TABLE public.gamdir_profiles ADD COLUMN identity_status text DEFAULT 'approved';
ALTER TABLE public.gamdir_accounts ADD COLUMN email_verified_at timestamptz DEFAULT now();
CREATE TABLE public.gamdir_categories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL);
ALTER TABLE public.gamdir_tasks
  ADD COLUMN description text,
  ADD COLUMN category_id uuid REFERENCES public.gamdir_categories(id),
  ADD COLUMN marketplace_visible boolean NOT NULL DEFAULT true,
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN project_code text,
  ADD COLUMN media_url text;
ALTER TABLE public.gamdir_tasks ALTER COLUMN tier_requirement TYPE smallint;
CREATE TABLE public.gamdir_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id),
  amount_usd numeric(12,2) NOT NULL, status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(), reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.gamdir_accounts(id), reviewer_note text,
  provider_reference text, paid_at timestamptz
);
INSERT INTO public.gamdir_accounts(id,email,status) VALUES
  ('10000000-0000-0000-0000-000000000001','banned-admin@fixture.invalid','banned'),
  ('10000000-0000-0000-0000-000000000002','banned-worker@fixture.invalid','banned'),
  ('10000000-0000-0000-0000-000000000003','legacy-tier-five@fixture.invalid','active');
INSERT INTO public.gamdir_profiles(id,role,tier_level) VALUES
  ('10000000-0000-0000-0000-000000000001','admin',5),
  ('10000000-0000-0000-0000-000000000002','worker',1),
  ('10000000-0000-0000-0000-000000000003','worker',5);
CREATE TABLE public.gamdir_email_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL,
  CONSTRAINT gamdir_email_events_kind_check CHECK (kind IN ('task_assigned','task_reminder','account_banned','document_approved','document_rejected'))
);
