CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.gamdir_accounts (id uuid PRIMARY KEY, email text, status text NOT NULL DEFAULT 'active');
CREATE TABLE public.gamdir_profiles (id uuid PRIMARY KEY REFERENCES public.gamdir_accounts(id), role text NOT NULL, wallet_balance_usd numeric DEFAULT 0);
CREATE TABLE public.gamdir_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, instructions text,
  status text NOT NULL DEFAULT 'open', is_sample boolean NOT NULL DEFAULT false,
  pay_rate_usd numeric NOT NULL DEFAULT 1, tier_requirement integer DEFAULT 1,
  task_kind text DEFAULT 'standard', work_type text DEFAULT 'text', source_text text,
  label_set jsonb NOT NULL DEFAULT '["TEXT"]'::jsonb, annotation_tool text DEFAULT 'text',
  requires_upload boolean DEFAULT false
);
CREATE TABLE public.gamdir_task_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid NOT NULL REFERENCES public.gamdir_tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id), assigned_by uuid REFERENCES public.gamdir_accounts(id),
  status text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','in_progress','submitted','completed','cancelled')),
  note text, due_at timestamptz, assigned_at timestamptz DEFAULT clock_timestamp(), updated_at timestamptz DEFAULT clock_timestamp(), completed_at timestamptz,
  UNIQUE(task_id,user_id)
);
CREATE TABLE public.gamdir_task_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), assignment_id uuid NOT NULL UNIQUE REFERENCES public.gamdir_task_assignments(id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.gamdir_tasks(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id),
  status text NOT NULL DEFAULT 'submitted' CONSTRAINT gamdir_task_submissions_status_check CHECK (status IN ('submitted','approved','rejected')),
  payload jsonb NOT NULL DEFAULT '{}', worker_notes text, evidence jsonb NOT NULL DEFAULT '[]', pay_rate_usd numeric NOT NULL DEFAULT 0,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(), reviewed_at timestamptz, reviewed_by uuid REFERENCES public.gamdir_accounts(id),
  reviewer_note text, paid_at timestamptz, payout_amount_usd numeric
);
CREATE TABLE public.gamdir_wallet_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id), amount_usd numeric NOT NULL,
  kind text NOT NULL, submission_id uuid REFERENCES public.gamdir_task_submissions(id) ON DELETE SET NULL, note text, created_by uuid REFERENCES public.gamdir_accounts(id), created_at timestamptz DEFAULT clock_timestamp()
);
CREATE FUNCTION public.gamdir_worker_is_assignable(p_user_id uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id = p.id WHERE p.id = p_user_id AND p.role IN ('worker','contributor') AND a.status = 'active');
$$;
INSERT INTO public.gamdir_accounts(id,email) VALUES
  ('897c83ca-2366-4a14-8815-53f6bcf83ad4','admin@fixture.invalid'),
  ('007d6dd1-b551-423a-981a-52cb5f5afb97','worker@fixture.invalid'),
  ('b87f833e-efd8-4a61-b664-48e0cf719f90','other@fixture.invalid');
INSERT INTO public.gamdir_profiles(id,role) VALUES
  ('897c83ca-2366-4a14-8815-53f6bcf83ad4','admin'),
  ('007d6dd1-b551-423a-981a-52cb5f5afb97','worker'),
  ('b87f833e-efd8-4a61-b664-48e0cf719f90','worker');
