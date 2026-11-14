-- Applied to the connected Gamdir Supabase project after explicit owner approval.
-- Server-side service-role queries continue; public anon/authenticated clients receive no policies.
ALTER TABLE public.gamdir_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gamdir_payouts ENABLE ROW LEVEL SECURITY;
