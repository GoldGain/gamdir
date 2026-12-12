import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { adminDb } from "@/lib/db";
import { AdminShell } from "@/components/admin/admin-shell";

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
    db.from("gamdir_voice_interviews").select("id", { count: "exact", head: true }).eq("status", "pending_review"),
  ]);
  // `userId` is intentionally resolved here so every admin route re-validates the
  // session and role before any child page runs its own queries.
  void userId;
  return (
    <AdminShell
      email={email}
      badges={{
        documents: documents.count ?? 0,
        assignments: assignments.count ?? 0,
        reviews: reviews.count ?? 0,
        interviews: interviews.count ?? 0,
      }}
    >
      {children}
    </AdminShell>
  );
}
