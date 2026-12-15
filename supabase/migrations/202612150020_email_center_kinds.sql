BEGIN;

ALTER TABLE public.gamdir_email_events
  DROP CONSTRAINT IF EXISTS gamdir_email_events_kind_check;

ALTER TABLE public.gamdir_email_events
  ADD CONSTRAINT gamdir_email_events_kind_check CHECK (
    kind IN (
      'task_assigned', 'task_reminder', 'account_banned', 'document_approved',
      'document_rejected', 'tier_promoted', 'task_rejected',
      'withdrawal_approved', 'custom_message'
    )
  );

COMMIT;
