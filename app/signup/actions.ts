"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { COOKIE, hashPassword, signToken } from "@/lib/session";

export async function createAccount(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email.includes("@") || password.length < 8) redirect("/signup?error=invalid");

  const db = adminDb();
  const { data: account, error } = await db
    .from("gamdir_accounts")
    .insert({ email, password_hash: hashPassword(password) })
    .select("id,email")
    .single();

  if (error || !account) redirect("/signup?error=exists");
  await db.from("gamdir_profiles").insert({ id: account.id, email: account.email });

  const jar = await cookies();
  jar.set(COOKIE, signToken(account.id), {
    httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 30,
  });
  redirect("/dashboard");
}
