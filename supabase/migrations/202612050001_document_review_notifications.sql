-- Document review decision notifications are audited separately from task and account emails.
ALTER TABLE public.gamdir_email_events
  DROP CONSTRAINT IF EXISTS gamdir_email_events_kind_check;

ALTER TABLE public.gamdir_email_events
  ADD CONSTRAINT gamdir_email_events_kind_check
  CHECK (kind IN ('task_assigned', 'task_reminder', 'account_banned', 'document_approved', 'document_rejected'));
