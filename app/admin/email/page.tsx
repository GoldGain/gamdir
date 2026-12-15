import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { PageHeader } from "@/components/admin/ui";
import EmailComposer, { type EmailWorker } from "@/components/admin/email-composer";
import AdminNotice from "../notice";

export const metadata: Metadata = { title: "Email Center", robots: { index: false, follow: false, googleBot: { index: false, follow: false } } };

type Search = { error?: string; updated?: string };

type Account = { id: string; email: string; status: string };
type Profile = { id: string; role: string | null; tier_level: number | null };
type Verification = { user_id: string; holder_name: string | null; reviewed_at: string | null };

export default async function AdminEmailPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const params = await searchParams;
  const db = adminDb();
  const accountsResult = await db.from("gamdir_accounts").select("id,email,status").eq("status", "active").order("email").limit(1000);
  const accounts = (accountsResult.data ?? []) as Account[];
  const ids = accounts.map((row) => row.id);
  const [profilesResult, verificationsResult] = ids.length ? await Promise.all([
    db.from("gamdir_profiles").select("id,role,tier_level").in("id", ids).limit(1000),
    db.from("gamdir_verifications").select("user_id,holder_name,reviewed_at").in("user_id", ids).eq("status", "approved").order("reviewed_at", { ascending: false }).limit(1000),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const profiles = new Map(((profilesResult.data ?? []) as Profile[]).map((row) => [row.id, row]));
  const names = new Map<string, string>();
  for (const row of (verificationsResult.data ?? []) as Verification[]) if (row.holder_name && !names.has(row.user_id)) names.set(row.user_id, row.holder_name);
  const workers: EmailWorker[] = accounts
    .filter((row) => ["worker", "contributor"].includes(profiles.get(row.id)?.role ?? ""))
    .map((row) => ({ id: row.id, email: row.email, name: names.get(row.id) ?? null, tier: profiles.get(row.id)?.tier_level ?? 0 }));

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Operations / Communications" title="Email Center" description="Prepare a worker email, copy it for manual delivery, open your mail app, or send through Resend when configured." />
      {params.updated && <AdminNotice error={false} message={params.updated === "sent" ? "Email sent through Resend." : params.updated === "skipped" ? "Resend not configured. Use Copy Email and send manually." : "Email delivery failed. Copy the message and send manually."} />}
      {params.error === "recipient" && <AdminNotice error message="That worker does not have a usable email address." />}
      {params.error === "invalid" && <AdminNotice error message="Choose a worker and template, then provide a subject and message." />}
      {accountsResult.error || profilesResult.error || verificationsResult.error ? <AdminNotice error message="Some worker records could not be loaded. Refresh before sending." /> : null}
      <EmailComposer workers={workers} resendConfigured={Boolean(process.env.RESEND_API_KEY)} />
    </div>
  );
}
