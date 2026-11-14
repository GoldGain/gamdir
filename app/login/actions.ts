"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { COOKIE, sessionCookieOptions, signToken, verifyPassword } from "@/lib/session";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(formData.get("password") ?? "").slice(0, 200);
  const { data: account } = await adminDb()
    .from("gamdir_accounts")
    .select("id,password_hash")
    .eq("email", email)
    .maybeSingle();
  if (!account || !verifyPassword(password, account.password_hash)) redirect("/login?error=credentials");

  const jar = await cookies();
  jar.set(COOKIE, signToken(account.id), sessionCookieOptions());
  const { data: profile } = await adminDb().from("gamdir_profiles").select("tier_level").eq("id", account.id).maybeSingle();
  redirect((profile?.tier_level ?? 0) > 0 ? "/dashboard" : "/dashboard/verify");
}
