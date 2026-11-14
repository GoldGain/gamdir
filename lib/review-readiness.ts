import "server-only";

import { adminDb } from "@/lib/db";

export async function getReviewReadiness() {
  try {
    const { count, error } = await adminDb()
      .from("gamdir_profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin");
    if (error) return { ready: false, error: true, adminCount: null };
    return { ready: (count ?? 0) > 0, error: false, adminCount: count ?? 0 };
  } catch {
    return { ready: false, error: true, adminCount: null };
  }
}
