import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { AdminShell } from "@/components/admin/admin-shell";
import { getInterviewReviewQueue } from "@/lib/interview-review";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Admin operations",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { userId, email } = await requireAdmin();
  const db = adminDb();
  const [documents, assignments, reviews, interviews] = await Promise.all([
    db.from("gamdir_verifications").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("gamdir_task_assignments").select("id", { count: "exact", head: true }).in("status", ["assigned", "in_progress", "submitted"]),
    db.from("gamdir_task_submissions").select("id", { count: "exact", head: true }).eq("status", "submitted"),
    getInterviewReviewQueue(userId, 0, 1),
  ]);
  // `userId` is intentionally resolved here so every admin route re-validates the
  // session and role before any child page runs its own queries. The queue RPC
  // applies the same eligibility rules used by the Interview Review page.
  return (
    <AdminShell
      email={email}
      badges={{
        documents: documents.count ?? 0,
        assignments: assignments.count ?? 0,
        reviews: reviews.count ?? 0,
        interviews: interviews.error ? 0 : interviews.total,
      }}
    >
      {children}
    </AdminShell>
  );
}
