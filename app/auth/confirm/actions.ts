"use server";

import { redirect } from "next/navigation";
import { hashAuthToken, isValidRawAuthToken } from "@/lib/auth-email";
import { adminDb } from "@/lib/db";
import { setSession } from "@/lib/session";

export async function confirmGamdirEmail(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  if (!isValidRawAuthToken(token)) redirect("/login?message=confirm-invalid");

  const { data: userId, error } = await adminDb().rpc("consume_gamdir_email_confirmation", {
    p_token_hash: hashAuthToken(token),
  });
  if (error || typeof userId !== "string") redirect("/login?message=confirm-invalid");

  try {
    await setSession(userId);
  } catch {
    redirect("/login?message=confirmed");
  }
  redirect("/dashboard");
}
