"use server";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export async function submitVerification(formData: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");

  const certificateId = String(formData.get("certificate_id") ?? "").trim().toUpperCase();
  if (!certificateId) redirect("/dashboard/verify?error=missing");

  let valid = false;
  let holder = "";
  try {
    const response = await fetch("https://certalyx.com/api/verify-certificate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ certificate_id: certificateId }),
      cache: "no-store",
    });
    if (response.ok) {
      const payload = await response.json();
      valid = payload.valid === true || payload.status === "valid";
      holder = String(payload.user_name ?? "");
    }
  } catch {
    valid = false;
  }

  if (!valid) redirect("/dashboard/verify?error=invalid");

  const db = adminDb();
  await db.from("gamdir_verifications").insert({
    user_id: userId,
    certificate_id: certificateId,
    tier_awarded: 1,
    status: "approved",
    reviewer_note: holder ? `Auto-verified holder: ${holder}` : "Auto-verified via registry",
  });

  const { data: profile } = await db.from("gamdir_profiles").select("tier_level").eq("id", userId).maybeSingle();
  const tier = Math.max(profile?.tier_level ?? 0, 1);
  await db.from("gamdir_profiles").update({ tier_level: tier }).eq("id", userId);

  redirect("/dashboard?verified=1");
}
