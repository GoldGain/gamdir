import "server-only";
import { adminDb } from "@/lib/db";

export async function getReviewReadiness() {
  try {
    const db = adminDb();
    const profiles = await db.from("gamdir_profiles").select("id").eq("role", "admin").limit(1000);
    if (profiles.error) return { ready: false, error: true, adminCount: null };
    const ids = (profiles.data ?? []).map((profile) => profile.id);
    if (!ids.length) return { ready: false, error: false, adminCount: 0 };
    const accounts = await db.from("gamdir_accounts").select("id", { count: "exact", head: true }).in("id", ids).eq("status", "active");
    if (accounts.error) return { ready: false, error: true, adminCount: null };
    return { ready: (accounts.count ?? 0) > 0, error: false, adminCount: accounts.count ?? 0 };
  } catch { return { ready: false, error: true, adminCount: null }; }
}
