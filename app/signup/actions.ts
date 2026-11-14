"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { COOKIE, hashPassword, sessionCookieOptions, signToken } from "@/lib/session";

export async function createAccount(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(formData.get("password") ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 200) redirect("/signup?error=invalid");

  const db = adminDb();
  const { data: account, error } = await db
    .from("gamdir_accounts")
    .insert({ email, password_hash: hashPassword(password) })
    .select("id,email")
    .single();
  if (error || !account) redirect("/signup?error=exists");

  const { error: profileError } = await db.from("gamdir_profiles").insert({ id: account.id, email: account.email });
  if (profileError) redirect("/signup?error=profile");

  const jar = await cookies();
  jar.set(COOKIE, signToken(account.id), sessionCookieOptions());
  redirect("/dashboard/verify");
}
