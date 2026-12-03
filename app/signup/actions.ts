"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { sendGamdirAuthEmailForAddress } from "@/lib/auth-email";
import { enforceAuthRateLimit, requestIpBucketValue } from "@/lib/auth-rate-limit";
import { hashPassword } from "@/lib/session";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function scheduleConfirmation(email: string) {
  after(async () => {
    await sendGamdirAuthEmailForAddress(email, "email_confirmation");
  });
}

export async function createAccount(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");
  const referralCode = String(formData.get("referral_code") ?? "").trim().toUpperCase().slice(0, 40);
  if (!EMAIL_PATTERN.test(email) || password.length < 12 || password.length > 200) redirect("/signup?error=invalid");
  if (password !== confirmPassword) redirect("/signup?error=mismatch");

  let ip: string | null;
  try {
    ip = await requestIpBucketValue();
  } catch {
    redirect("/signup?error=unavailable");
  }
  if (!ip) redirect("/signup?error=unavailable");
  const rate = await enforceAuthRateLimit("signup", [
    { kind: "ip", value: ip, limit: 12, windowSeconds: 3600, blockSeconds: 3600 },
    { kind: "email", value: email, limit: 3, windowSeconds: 3600, blockSeconds: 3600 },
  ]);
  if (rate === "limited") redirect("/signup?error=rate");
  if (rate === "unavailable") redirect("/signup?error=unavailable");

  let db;
  try {
    db = adminDb();
  } catch {
    redirect("/signup?error=unavailable");
  }
  const { data: account, error } = await db
    .from("gamdir_accounts")
    .insert({ email, password_hash: hashPassword(password) })
    .select("id,email")
    .single();

  if (error?.code === "23505") {
    scheduleConfirmation(email);
    redirect("/signup?sent=1");
  }
  if (error || !account) redirect("/signup?error=unavailable");

  const { error: profileError } = await db.from("gamdir_profiles").insert({ id: account.id, email: account.email });
  if (profileError) redirect("/signup?error=profile");

  if (referralCode) {
    await db.rpc("record_gamdir_referral_signup", { p_code: referralCode, p_referred_user_id: account.id });
  }

  scheduleConfirmation(account.email);
  redirect("/signup?sent=1");
}
