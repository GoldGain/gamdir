export const adminErrorCopy: Record<string, string> = {
  qualification_schema: "The strict qualification database migration is unavailable. Review decisions are disabled to prevent a legacy direct unlock.",
  documents: "The certificate and resume must be present, and the applicant must have completed the ownership attestation.",
  assessment_mismatch: "This attempt is not linked to the current approved documents. Reject it and ask the contributor to take the current assessment.",
  payout_details: "The payout destination could not be decrypted. Restore the encryption key and verify the destination before processing.",
  review_note: "A substantive rejection reason is required. The worker sees this text.",
  assessment_note: "Add a review note of at least 12 characters and choose approve or reject.",
  assessment_review: "The assessment decision could not be completed. Refresh and check its current status.",
  review: "The document decision could not be completed. Check whether it is still pending.",
  stale: "This record changed since the page loaded. Refresh before taking another action.",
  transition: "That payout status transition is not allowed.",
  reference: "A reference for the completed transfer is required before marking a payout paid.",
  wallet: "The account does not have enough wallet balance for this payout to be recorded as paid.",
  payout_note: "Add an audit note of at least 12 characters for this payout decision.",
  payout_save: "The payout decision could not be recorded. Refresh and check its status.",
  account_note: "Add an account-status reason of at least 12 characters.",
  account_status: "The account status was not changed. Refresh and try again.",
  protected: "Administrator accounts and your own account cannot be banned here.",
  task_create: "The task could not be created. Check every field and try again.",
  task_archive: "The task status could not be changed. Refresh and try again.",
  task_visibility: "The marketplace visibility change could not be saved.",
  voice_visibility: "Voice-conversation tasks must remain public.",
  voice_assignment: "Voice-conversation tasks cannot be privately assigned.",
  assignment: "The task could not be assigned. Refresh and try again.",
  assignment_qualified: "That worker has not completed document and assessment approval, so the task was not assigned.",
  assignment_inactive: "That account is banned. Reinstate it before assigning work.",
  assignment_admin: "Administrator accounts cannot be assigned worker tasks.",
  assignment_closed: "Only open tasks can be assigned. Restore this task first.",
  reminder: "The reminder could not be sent. Refresh and try again.",
  reminder_wait: "A reminder was already sent to this worker in the last 10 minutes. Try again shortly.",
  reminder_inactive: "Banned accounts cannot receive reminders.",
  ban_stale: "The applicant or account details could not be verified. No email was sent and no ban was applied.",
  ban_not_invalid: "This action is available only for a pending verification with a current invalid registry result. No email was sent and no ban was applied.",
  ban_email_skipped: "Resend is not configured, so no warning was sent and the account was not banned.",
  ban_email_failed: "Resend did not accept the warning, so the account was not banned.",
  ban_after_email: "Resend accepted the warning, but the account ban could not be recorded. Check the account and email audit before retrying.",
  invalid: "The submitted operation was incomplete or invalid.",
};

export const adminUpdatedCopy: Record<string, string> = {
  banned: "Account banned and active sessions revoked.",
  unbanned: "Account reinstated. The user must sign in again.",
  payout: "Payout status and wallet ledger updated.",
  certificate: "Documents approved. The applicant can now take the assessment.",
  assessment: "Assessment decision recorded.",
  created: "Task added to the library.",
  archived: "Task archived. It no longer appears as open.",
  restored: "Task restored to the open library.",
  visible: "Task is now visible in the marketplace.",
  hidden: "Task is now hidden from the marketplace.",
  assigned: "Task assigned to the selected worker.",
  reminder: "Reminder email processed.",
  ban_notified: "Resend accepted the warning; the account is banned, active sessions are revoked, and the ban is in the audit log.",
};

export function mailSuffixCopy(mail: string | undefined) {
  if (mail === "sent") return " Notification email sent.";
  if (mail === "skipped") return " Email was not sent because Resend is not configured.";
  if (mail === "failed") return " The notification email could not be delivered.";
  return "";
}
