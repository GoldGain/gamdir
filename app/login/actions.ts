"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { COOKIE, signToken, verifyPassword } from "@/lib/session";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  const db = adminDb();
  const { data: account } = await db
    .from("gamdir_accounts")
    .select("id,password_hash")
    .eq("email", email)
    .maybeSingle();

  if (!account || !verifyPassword(password, account.password_hash)) redirect("/login?error=credentials");

  const jar = await cookies();
  jar.set(COOKIE, signToken(account.id), {
    httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 30,
  });
  redirect("/dashboard");
}
