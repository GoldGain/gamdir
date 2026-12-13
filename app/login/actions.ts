"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { sendGamdirAuthEmail } from "@/lib/auth-email";
import { clearSuccessfulLoginRateLimits, enforceAuthRateLimit, requestIpBucketValue } from "@/lib/auth-rate-limit";
import { loginRateSubjects } from "@/lib/login-policy";
import { setSession, verifyPassword } from "@/lib/session";
import { isRequestBlockedFor } from "@/lib/access-control-server";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUMMY_PASSWORD_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(formData.get("password") ?? "").slice(0, 200);
  if (!EMAIL_PATTERN.test(email) || password.length === 0) redirect("/login?error=credentials");

  let ip: string | null;
  try {
    ip = await requestIpBucketValue();
  } catch {
    redirect("/login?error=unavailable");
  }
  if (!ip) redirect("/login?error=unavailable");
  const rate = await enforceAuthRateLimit("login", loginRateSubjects(ip, email));
  if (rate === "limited") redirect("/login?error=rate");
  if (rate === "unavailable") redirect("/login?error=unavailable");

  let account;
  try {
    const result = await adminDb()
      .from("gamdir_accounts")
      .select("id,email,password_hash,email_verified_at,session_version,status")
      .eq("email", email)
      .maybeSingle();
    if (result.error) redirect("/login?error=unavailable");
    account = result.data;
  } catch {
    redirect("/login?error=unavailable");
  }

  const passwordMatches = verifyPassword(password, account?.password_hash ?? DUMMY_PASSWORD_HASH);
  if (!account || !passwordMatches) redirect("/login?error=credentials");
  if (account.status !== "active") redirect("/login?error=credentials");

  if (!account.email_verified_at) {
    after(async () => {
      await sendGamdirAuthEmail(account.id, account.email, "email_confirmation");
    });
    redirect("/login?message=confirm");
  }

  const { data: profile } = await adminDb().from("gamdir_profiles").select("tier_level,role").eq("id", account.id).maybeSingle();
  if (await isRequestBlockedFor(account.email, profile?.role)) redirect("/access-denied");

  try {
    await setSession(account.id, account.session_version);
  } catch {
    redirect("/login?error=credentials");
  }
  after(async () => {
    await clearSuccessfulLoginRateLimits(ip, email);
  });
  if (profile?.role === "admin") redirect("/admin");
  redirect("/dashboard");
}
