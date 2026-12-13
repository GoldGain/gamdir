"use client";

import { useState } from "react";
import { banAndNotifyInvalidCertificate, blockIpAddress, sendReminder, setAccountStatus, unblockIpAddress } from "@/app/admin/actions";
import { Modal, SubmitButton } from "@/components/admin/dialog";
import { dangerButton, fieldClass, primaryButton, quietButton } from "@/components/admin/ui";

export function AccountStatusDialog({ userId, email, displayName, status, banReason }: {
  userId: string;
  email: string;
  displayName: string | null;
  status: string;
  banReason: string | null;
}) {
  const [open, setOpen] = useState(false);
  const banned = status === "banned";
  const nextStatus = banned ? "active" : "banned";

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={banned ? quietButton : `${quietButton} !border-rose-300/25 !text-rose-100 hover:!border-rose-300/50`} aria-haspopup="dialog">
        {banned ? "Reinstate" : "Ban user"}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={banned ? "Reinstate account" : "Ban account"}
        description={`${displayName || email} · ${email}`}
      >
        <form action={setAccountStatus} className="space-y-4">
          <input type="hidden" name="user_id" value={userId} />
          <input type="hidden" name="next_status" value={nextStatus} />
          {!banned && (
            <div className="rounded-xl border border-rose-300/20 bg-rose-400/[.06] px-4 py-3 text-xs leading-5 text-rose-100">
              Banning immediately invalidates every active session, freezes task access and payouts, and sends the account-suspension email. The reason is stored in the audit log.
            </div>
          )}
          {banned && banReason && <p className="rounded-xl border border-white/[.07] bg-[#081320] px-4 py-3 text-xs leading-5 text-slate-400">Previous ban reason: {banReason}</p>}
          <label className="block text-xs text-slate-300">
            {banned ? "Reason for reinstatement" : "Reason for the ban"}
            <textarea name="reviewer_note" minLength={12} maxLength={600} required rows={4} placeholder={banned ? "Appeal reviewed; identity documents verified and the violation was resolved." : "Duplicate accounts used to resubmit the same assessment answers."} className={fieldClass} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
            <SubmitButton className={banned ? primaryButton : dangerButton} pendingLabel="Saving…">{banned ? "Reinstate account" : "Ban user"}</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function ReminderButton({ userId }: { userId: string }) {
  return (
    <form action={sendReminder}>
      <input type="hidden" name="user_id" value={userId} />
      <SubmitButton className={quietButton} pendingLabel="Sending…">Send reminder</SubmitButton>
    </form>
  );
}

export function BlockIpDialog({ ip, country, banned }: { ip: string; country: string | null; banned: boolean }) {
  const [open, setOpen] = useState(false);
  if (banned) {
    return (
      <form action={unblockIpAddress}>
        <input type="hidden" name="ip_address" value={ip} />
        <input type="hidden" name="return_to" value="users" />
        <SubmitButton className={`${quietButton} !border-rose-300/30 !text-rose-100 hover:!border-rose-300/60`} pendingLabel="Unblocking…">Unblock IP</SubmitButton>
      </form>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-400/40 bg-red-500/[.12] px-3 py-2 text-[11px] font-semibold text-red-100 transition hover:border-red-400/70 hover:bg-red-500/20" aria-haspopup="dialog">
        Block IP
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Block this IP address" description={`${ip}${country ? ` · ${country}` : ""}`}>
        <form action={blockIpAddress} className="space-y-4">
          <input type="hidden" name="ip_address" value={ip} />
          <input type="hidden" name="return_to" value="users" />
          <div className="rounded-xl border border-rose-300/20 bg-rose-400/[.06] px-4 py-3 text-xs leading-5 text-rose-100">
            Every visitor on this network will immediately see the white Access Denied page, including users with an active session. Administrator accounts always bypass IP and country bans.
          </div>
          <label className="block text-xs text-slate-300">
            Reason (stored in the audit log)
            <input name="reason" required minLength={4} maxLength={600} defaultValue="This network is not permitted to access Gamdir." className={fieldClass} />
          </label>
          <label className="block text-xs text-slate-300">
            Expires (optional)
            <input type="datetime-local" name="banned_until" className={fieldClass} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
            <SubmitButton className={dangerButton} pendingLabel="Blocking…">Block IP</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function BanAndNotifyButton({ verificationId, applicant, email, certificateId }: {
  verificationId: string;
  applicant: string;
  email: string;
  certificateId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={dangerButton} aria-haspopup="dialog">Ban &amp; Notify</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Ban and notify applicant" description={`${applicant} · ${email}`}>
        <form action={banAndNotifyInvalidCertificate} className="space-y-4">
          <input type="hidden" name="verification_id" value={verificationId} />
          <div className="rounded-xl border border-rose-300/20 bg-rose-400/[.06] px-4 py-3 text-xs leading-5 text-rose-100">
            This will send the fraudulent-certificate warning to the account email for Certificate {certificateId}. The account is banned and active sessions are revoked only after Resend accepts the email. The action is recorded in the admin audit log.
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
            <SubmitButton className={dangerButton} pendingLabel="Sending, then banning…">Ban &amp; Notify</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}
