import "server-only";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export async function requireAdmin() {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const { data: profile, error } = await adminDb()
    .from("gamdir_profiles")
    .select("role,email")
    .eq("id", userId)
    .maybeSingle();
  if (error || profile?.role !== "admin") redirect("/dashboard");
  return { userId, email: profile.email as string | null };
}
