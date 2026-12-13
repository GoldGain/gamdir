import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { setAssessmentOverride } from "@/app/admin/actions";
import { Badge, Card, Empty, ErrorBanner, PageHeader, Pager, TableHead, TableShell, formatDateTime } from "@/components/admin/ui";
import { PAGE_SIZE, emailsFor, pageIndex } from "../data";

export const metadata: Metadata = { title: "Assessment outcomes", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

export default async function AssessmentOutcomesPage({ searchParams }: { searchParams: Promise<{ page?: string; error?: string; updated?: string }> }) {
  await requireAdmin();
  const params = await searchParams;
  const page = pageIndex(params.page);
  const db = adminDb();
  const results = await db.from("gamdir_assessment_attempts")
    .select("id,user_id,score,passed,review_status,cooldown_until,submitted_at", { count: "exact" })
    .order("submitted_at", { ascending: false })
    .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
  const attempts = results.data ?? [];
  const overridesResult = await db.from("gamdir_qualification_overrides").select("id,user_id,action,note,created_at").order("created_at", { ascending: false }).limit(12);
  const overrides = overridesResult.data ?? [];
  const activeOverrideUsers = new Set<string>();
  for (const override of overrides) {
    if (!activeOverrideUsers.has(override.user_id) && override.action === "enabled") activeOverrideUsers.add(override.user_id);
  }
  const emails = await emailsFor([...attempts.map((attempt) => attempt.user_id), ...overrides.map((override) => override.user_id)]);
  const errorCopy: Record<string, string> = {
    override_worker: "No active contributor account was found for that email.",
    override_role: "Only contributor accounts can receive an assessment override.",
    override_note: "Add at least 12 characters explaining why this override is required.",
    override_failed: "The override could not be saved. Refresh and try again.",
  };

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations / Assessment outcomes"
        title="Automatic assessment results"
        description="Assessments are graded by the system. A verified score of 8/10 or higher is automatically approved; lower scores show Failed and receive a 24-hour retake cooldown. No assessment review decision is required from admins."
      />
      {params.error && <ErrorBanner>{errorCopy[params.error] ?? "The operation could not be completed."}</ErrorBanner>}
      {params.updated === "override_enabled" && <p role="status" className="rounded-xl border border-amber-300/25 bg-amber-300/[.07] px-4 py-3 text-sm text-amber-50">Manual assessment access is enabled and recorded in the audit history. The contributor can access eligible work without submitting an assessment.</p>}
      {params.updated === "override_disabled" && <p role="status" className="rounded-xl border border-[#2ee6c8]/25 bg-[#2ee6c8]/[.07] px-4 py-3 text-sm text-[#b9f7ec]">Manual assessment access is disabled. The normal interview, document and assessment requirements apply again.</p>}
      <Card className="border-amber-300/25 bg-[linear-gradient(135deg,rgba(245,190,70,.08),rgba(15,29,46,.8))] p-5">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="max-w-2xl"><p className="font-mono text-[10px] font-semibold uppercase tracking-[.2em] text-amber-200">Admin-only operational control</p><h2 className="mt-2 text-lg font-semibold text-white">Manual assessment pass</h2><p className="mt-2 text-xs leading-5 text-slate-300">Use only for a approved test account or a documented exception. This does not create a fake assessment attempt; it creates an auditable override, records the admin note, and can be disabled at any time. Normal contributors still follow the standard process.</p></div>
          <form action={setAssessmentOverride} className="grid w-full max-w-xl gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className="text-xs text-slate-300">Contributor email<input name="email" type="email" required maxLength={254} placeholder="worker@example.com" className="mt-2 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2.5 text-sm text-white outline-none focus:border-amber-300/60" /></label>
            <input type="hidden" name="enabled" value="1" />
            <label className="sm:col-span-2 text-xs text-slate-300">Audit reason<textarea name="note" required minLength={12} maxLength={600} rows={2} placeholder="Documented operational exception and approval reason." className="mt-2 w-full rounded-lg border border-white/10 bg-[#081320] px-3 py-2.5 text-sm text-white outline-none focus:border-amber-300/60" /></label>
            <button className="rounded-lg bg-amber-300 px-4 py-2.5 text-xs font-semibold text-[#241b05] transition hover:bg-amber-200 sm:col-span-2 sm:justify-self-end">Enable manual pass</button>
          </form>
        </div>
      </Card>
      <Card className="border-[#2ee6c8]/20 p-5">
        <p className="text-sm font-semibold text-white">Document review stays separate.</p>
        <p className="mt-2 text-xs leading-5 text-slate-400">Applicants must still have their certificate and resume approved by an administrator before starting the assessment. A passing score updates Tier 1 access immediately after that document requirement is satisfied.</p>
      </Card>
      {results.error && <ErrorBanner>Assessment outcomes could not be loaded. Do not assume the list is empty.</ErrorBanner>}
      <section aria-label="Assessment outcomes">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div><h2 className="text-lg font-semibold tracking-[-.02em] text-white">Recent attempts</h2><p className="mt-1 text-xs text-slate-500">Read-only results; no approve/reject actions are available.</p></div>
          <Badge>{results.error ? "Unavailable" : `${results.count ?? 0} attempts`}</Badge>
        </div>
        {results.error ? null : attempts.length === 0 ? (
          <Empty title="No assessment attempts yet">Passing scores will be approved automatically when submitted.</Empty>
        ) : (
          <>
            <TableShell caption="Assessment outcomes" minWidth={720}>
              <TableHead columns={["Applicant", "Score", "Outcome", "Submitted"]} />
              <tbody>
                {attempts.map((attempt) => {
                  const passed = attempt.passed === true && Number(attempt.score) >= 8 && attempt.review_status === "approved";
                  const activeCooldown = !passed && attempt.cooldown_until && Date.parse(attempt.cooldown_until) > Date.now();
                  return <tr key={attempt.id} className="border-t border-white/[.06] align-middle">
                    <td className="px-4 py-4"><p className="text-sm font-medium text-white">{emails.get(attempt.user_id) ?? attempt.user_id}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{attempt.id.slice(0, 8)}</p></td>
                    <td className="px-4 py-4 font-mono text-lg text-white">{attempt.score}/10</td>
                    <td className="px-4 py-4"><Badge tone={passed ? "green" : attempt.passed ? "neutral" : "amber"}>{passed ? "Auto-approved" : activeCooldown ? "Failed · 24h cooldown" : attempt.passed ? attempt.review_status.replaceAll("_", " ") : "Failed"}</Badge></td>
                    <td className="px-4 py-4 text-[11px] text-slate-300">{formatDateTime(attempt.submitted_at)}</td>
                  </tr>;
                })}
              </tbody>
            </TableShell>
            <Pager basePath="/admin/assessments" pageParam="page" page={page} total={results.count ?? 0} pageSize={PAGE_SIZE} />
          </>
        )}
      </section>
      <section aria-label="Assessment override audit history">
        <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="text-lg font-semibold tracking-[-.02em] text-white">Override audit history</h2><p className="mt-1 text-xs text-slate-500">Every enable and disable action is retained with its reason.</p></div><Badge tone={overridesResult.error ? "red" : "neutral"}>{overridesResult.error ? "Unavailable" : `${overrides.length} recent events`}</Badge></div>
        {overridesResult.error ? <ErrorBanner>Override history could not be loaded.</ErrorBanner> : overrides.length === 0 ? <Empty title="No manual overrides">The normal qualification workflow is active for every contributor.</Empty> : <TableShell caption="Assessment override audit history" minWidth={860}><TableHead columns={["Contributor", "Action", "Reason", "Recorded", "Control"]} /><tbody>{overrides.map((override) => { const email = emails.get(override.user_id); return <tr key={override.id} className="border-t border-white/[.06] align-top"><td className="px-4 py-4 text-sm text-white">{email ?? override.user_id}</td><td className="px-4 py-4"><Badge tone={override.action === "enabled" ? "amber" : "green"}>{override.action === "enabled" ? "Manual pass enabled" : "Disabled"}</Badge></td><td className="max-w-md px-4 py-4 text-xs leading-5 text-slate-400">{override.note}</td><td className="whitespace-nowrap px-4 py-4 text-[11px] text-slate-300">{formatDateTime(override.created_at)}</td><td className="px-4 py-4">{override.action === "enabled" && activeOverrideUsers.has(override.user_id) && email ? <form action={setAssessmentOverride}><input type="hidden" name="email" value={email} /><input type="hidden" name="enabled" value="0" /><input type="hidden" name="note" value="Manual assessment override disabled by administrator." /><button className="text-[11px] font-medium text-rose-200 hover:text-white">Disable</button></form> : <span className="text-[11px] text-slate-600">—</span>}</td></tr>; })}</tbody></TableShell>}
      </section>
    </div>
  );
}
