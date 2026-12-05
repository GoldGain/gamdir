import type { Metadata } from "next";
import { resendCertificateDecision } from "@/app/admin/actions";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { adminErrorCopy, adminUpdatedCopy } from "@/lib/admin-messages";
import AdminNotice from "../notice";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, formatDateTime } from "@/components/admin/ui";
import { DocumentReviewDialog } from "@/components/admin/document-review-dialog";
import { BanAndNotifyButton } from "@/components/admin/user-actions";
import { PAGE_SIZE, emailsFor, pageIndex, waitingFor } from "../data";

export const metadata: Metadata = { title: "Verification queue", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Search = { error?: string; updated?: string; page?: string };

type Verification = {
  id: string;
  user_id: string;
  certificate_id: string | null;
  issuer: string | null;
  holder_name: string | null;
  holder_attested: boolean;
  evidence_url: string | null;
  certificate_file_path: string | null;
  resume_file_path: string | null;
  certificate_verification_status: string | null;
  reviewer_note: string | null;
  submitted_at: string;
};

function registryTone(status: string | null): "green" | "amber" | "red" | "neutral" {
  if (status === "valid") return "green";
  if (status === "invalid") return "red";
  if (status === "unavailable") return "amber";
  return "neutral";
}

export default async function VerificationQueuePage({ searchParams }: { searchParams: Promise<Search> }) {
  const { userId } = await requireAdmin();
  const params = await searchParams;
  const page = pageIndex(params.page);
  const db = adminDb();
  const [pendingResult, recentResult, weekResult] = await Promise.all([
    db.from("gamdir_verifications")
      .select("id,user_id,certificate_id,issuer,holder_name,holder_attested,evidence_url,certificate_file_path,resume_file_path,certificate_verification_status,reviewer_note,submitted_at", { count: "exact" })
      .eq("status", "pending")
      .order("submitted_at", { ascending: true })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1),
    db.from("gamdir_verifications")
      .select("id,user_id,status,reviewer_note,reviewed_at")
      .in("status", ["approved", "rejected"])
      .order("reviewed_at", { ascending: false })
      .limit(6),
    db.from("gamdir_verifications").select("id", { count: "exact", head: true }).gte("reviewed_at", new Date(Date.now() - 7 * 86_400_000).toISOString()),
  ]);

  const pending = (pendingResult.data ?? []) as Verification[];
  const recent = recentResult.data ?? [];
  const emails = await emailsFor([...pending.map((row) => row.user_id), ...recent.map((row) => row.user_id)]);
  const oldest = pending[0]?.submitted_at ?? null;
  void userId;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations / Verification queue"
        title="Document review"
        description="Each row is one applicant's certificate and resume. Approving documents unlocks the assessment — it never unlocks tasks on its own."
      />

      {params.error && <AdminNotice key={`error-${params.error}`} error message={adminErrorCopy[params.error] ?? "The document decision was not completed."} />}
      {params.updated && <AdminNotice key={`updated-${params.updated}`} error={false} message={adminUpdatedCopy[params.updated] ?? "Record updated."} />}
      {pendingResult.error && <ErrorBanner>The document queue could not be loaded. Do not assume the queue is empty.</ErrorBanner>}

      <section aria-label="Queue summary" className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Waiting now</p><p className="mt-2 font-mono text-2xl text-white">{pendingResult.count ?? "—"}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Oldest waiting</p><p className="mt-2 font-mono text-2xl text-white">{oldest ? waitingFor(oldest) : "—"}</p></Card>
        <Card className="p-4"><p className="font-mono text-[10px] uppercase tracking-[.14em] text-slate-500">Decided this week</p><p className="mt-2 font-mono text-2xl text-white">{weekResult.error ? "—" : weekResult.count ?? 0}</p></Card>
      </section>

      <section id="documents" className="scroll-mt-24">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-[-.02em] text-white">Pending documents</h2>
            <p className="mt-1 text-xs text-slate-500">Preview the private files before deciding. The rejection reason is shown to the worker.</p>
          </div>
          <Badge tone={pending.length ? "amber" : "green"}>{pendingResult.count ?? 0} pending</Badge>
        </div>

        {pendingResult.error ? (
          <Empty title="Document reviews could not be loaded">Refresh the page before making any decision.</Empty>
        ) : pending.length === 0 ? (
          <Empty title="No documents awaiting review">When a worker submits a certificate and resume, the row appears here.</Empty>
        ) : (
          <>
            <TableShell caption="Pending document verifications" minWidth={1040}>
              <TableHead columns={["Applicant", "Certificate ID", "Documents", "Submitted", "Registry", "Decision"]} />
              <tbody>
                {pending.map((item) => (
                  <tr key={item.id} className="border-t border-white/[.06] align-top">
                    <td className="px-4 py-4">
                      <p className="text-sm font-medium text-white">{item.holder_name || <span className="text-slate-500">Name not provided</span>}</p>
                      <p className="mt-1 max-w-56 truncate text-[11px] text-slate-400" title={emails.get(item.user_id)}>{emails.get(item.user_id) ?? item.user_id}</p>
                      <p className="mt-1 text-[10px] text-slate-600">{item.issuer || "Issuer not provided"}{item.holder_attested ? " · Holder attested" : " · Attestation missing"}</p>
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-mono text-xs text-slate-200">{item.certificate_id || "—"}</p>
                      {item.evidence_url?.startsWith("https://") && <a href={item.evidence_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-block text-[10px] text-[#9ec6ff] hover:underline">Issuer evidence ↗</a>}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-col gap-1.5">
                        {item.certificate_file_path ? (
                          <a href={`/admin/documents/${item.id}/certificate`} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-[#9ec6ff] transition hover:border-[#2ee6c8]/40 hover:text-white">Certificate <span aria-hidden="true">↗</span></a>
                        ) : <span className="rounded-md border border-amber-300/20 px-2.5 py-1.5 text-[11px] text-amber-100/80">Certificate missing</span>}
                        {item.resume_file_path ? (
                          <a href={`/admin/documents/${item.id}/resume`} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1.5 text-[11px] text-[#9ec6ff] transition hover:border-[#2ee6c8]/40 hover:text-white">Resume <span aria-hidden="true">↗</span></a>
                        ) : <span className="rounded-md border border-amber-300/20 px-2.5 py-1.5 text-[11px] text-amber-100/80">Resume missing</span>}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <p className="text-[11px] text-slate-300">{formatDateTime(item.submitted_at)}</p>
                      <p className="mt-1 text-[10px] text-slate-500">Waiting {waitingFor(item.submitted_at)}</p>
                    </td>
                    <td className="px-4 py-4"><Badge tone={registryTone(item.certificate_verification_status)}>{(item.certificate_verification_status || "not checked").replaceAll("_", " ")}</Badge></td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-2">
                        <DocumentReviewDialog
                          verificationId={item.id}
                          applicant={item.holder_name || emails.get(item.user_id) || "Applicant"}
                          certificateId={item.certificate_id}
                          hasCertificate={Boolean(item.certificate_file_path)}
                          hasResume={Boolean(item.resume_file_path)}
                        />
                        {item.certificate_verification_status === "invalid" && item.certificate_id && (
                          <BanAndNotifyButton
                            verificationId={item.id}
                            applicant={item.holder_name || "Applicant"}
                            email={emails.get(item.user_id) ?? ""}
                            certificateId={item.certificate_id}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
            <Pager basePath="/admin/verification" pageParam="page" page={page} total={pendingResult.count ?? 0} pageSize={PAGE_SIZE} />
          </>
        )}
        <p className="mt-3 text-[11px] leading-5 text-slate-600">Review the uploaded certificate and resume, then approve to unlock the assessment or reject with a reason. Certalyx results are optional issuer evidence and do not require a special approval note.</p>
      </section>

      <section aria-label="Recent decisions">
        <h2 className="mb-3 text-sm font-semibold text-slate-200">Recently decided</h2>
        {recentResult.error ? (
          <p className="text-xs text-rose-200">Recent decisions could not be loaded.</p>
        ) : recent.length === 0 ? (
          <p className="text-xs text-slate-500">No document decisions recorded yet.</p>
        ) : (
          <ul className="divide-y divide-white/[.06] rounded-2xl border border-white/[.07] bg-[#0f1d2e]">
            {recent.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-xs text-slate-200">{emails.get(item.user_id) ?? item.user_id}</p>
                  {item.reviewer_note && <p className="mt-1 max-w-3xl truncate text-[11px] text-slate-500" title={item.reviewer_note}>{item.reviewer_note}</p>}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[10px] text-slate-500">{formatDateTime(item.reviewed_at)}</span>
                  <Badge tone={item.status === "approved" ? "green" : "red"}>{item.status}</Badge>
                  <form action={resendCertificateDecision}>
                    <input type="hidden" name="verification_id" value={item.id} />
                    <button type="submit" className="rounded-md border border-white/10 px-2 py-1 text-[10px] text-[#9ec6ff] transition hover:border-[#2ee6c8]/40 hover:text-white">Resend notification</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
