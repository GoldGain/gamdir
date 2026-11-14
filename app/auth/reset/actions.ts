"use server";

import { redirect } from "next/navigation";
import { enforceAuthRateLimit, requestIpBucketValue } from "@/lib/auth-rate-limit";
import { hashAuthToken, isValidRawAuthToken } from "@/lib/auth-email";
import { adminDb } from "@/lib/db";
import { hashPassword, setSession } from "@/lib/session";

function returnToReset(token: string, error: string): never {
  redirect(`/auth/reset?token=${encodeURIComponent(token)}&error=${encodeURIComponent(error)}`);
}

export async function completeGamdirPasswordReset(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  const confirmation = String(formData.get("password_confirmation") ?? "");
  if (!isValidRawAuthToken(token)) redirect("/forgot-password?sent=1");
  if (password.length < 12 || password.length > 200) returnToReset(token, "password");
  if (password !== confirmation) returnToReset(token, "mismatch");

  let ip: string | null;
  try {
    ip = await requestIpBucketValue();
  } catch {
    returnToReset(token, "unavailable");
  }
  if (!ip) returnToReset(token, "unavailable");
  const ipRate = await enforceAuthRateLimit("password_reset_submit", [
    { kind: "ip", value: ip, limit: 10, windowSeconds: 3600, blockSeconds: 3600 },
  ]);
  if (ipRate === "limited") returnToReset(token, "rate");
  if (ipRate === "unavailable") returnToReset(token, "unavailable");

  const tokenHash = hashAuthToken(token);
  let tokenIsValid = false;
  try {
    const { data, error } = await adminDb().rpc("check_gamdir_auth_token", {
      p_token_hash: tokenHash,
      p_token_type: "password_reset",
    });
    tokenIsValid = !error && data === true;
  } catch {
    returnToReset(token, "unavailable");
  }
  if (!tokenIsValid) returnToReset(token, "invalid");

  const tokenRate = await enforceAuthRateLimit("password_reset_submit", [
    { kind: "token", value: tokenHash, limit: 4, windowSeconds: 3600, blockSeconds: 3600 },
  ]);
  if (tokenRate === "limited") returnToReset(token, "rate");
  if (tokenRate === "unavailable") returnToReset(token, "unavailable");

  let resetResult;
  try {
    resetResult = await adminDb().rpc("complete_gamdir_password_reset", {
      p_token_hash: tokenHash,
      p_password_hash: hashPassword(password),
    });
  } catch {
    returnToReset(token, "unavailable");
  }
  if (resetResult.error || typeof resetResult.data !== "string") returnToReset(token, "invalid");

  try {
    await setSession(resetResult.data);
  } catch {
    redirect("/login?message=reset-complete");
  }
  redirect("/dashboard");
}
