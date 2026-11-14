"use server";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export async function submitVerification(formData: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");

  const certificateId = String(formData.get("certificate_id") ?? "").trim().slice(0, 160);
  const issuer = String(formData.get("issuer") ?? "").trim().slice(0, 100);
  const holderName = String(formData.get("holder_name") ?? "").trim().slice(0, 150);
  const holderAttested = formData.get("holder_attested") === "on";
  const rawEvidenceUrl = String(formData.get("evidence_url") ?? "").trim().slice(0, 2048);
  if (!certificateId || issuer.length < 2 || holderName.length < 2) redirect("/dashboard/verify?error=missing");
  if (!holderAttested) redirect("/dashboard/verify?error=attest");

  let evidenceUrl: string | null = null;
  if (rawEvidenceUrl) {
    let parsed: URL;
    try {
      parsed = new URL(rawEvidenceUrl);
    } catch {
      redirect("/dashboard/verify?error=url");
    }
    if (parsed!.protocol !== "https:") redirect("/dashboard/verify?error=url");
    evidenceUrl = parsed!.toString();
  }

  const db = adminDb();
  const { data: verificationId, error: createError } = await db.rpc("submit_gamdir_verification", {
    p_user_id: userId,
    p_certificate_id: certificateId,
    p_issuer: issuer,
    p_holder_name: holderName,
    p_holder_attested: holderAttested,
    p_evidence_url: evidenceUrl,
  });
  if (createError) {
    if (createError.message.includes("certificate_pending")) redirect("/dashboard/verify?error=pending");
    if (createError.message.includes("certificate_rate_limited")) redirect("/dashboard/verify?error=rate");
    redirect("/dashboard/verify?error=save");
  }
  if (!verificationId) redirect("/dashboard/verify?error=save");

  let status: "rejected" | "pending" = "pending";
  let reviewerNote = "Awaiting issuer verification and an independent holder-to-applicant identity match.";
  if (issuer.toLowerCase() === "certalyx") {
    try {
      const response = await fetch("https://certalyx.com/api/verify-certificate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ certificate_id: certificateId }),
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (response.ok) {
        const payload = await response.json() as { valid?: unknown; status?: unknown };
        if (payload.valid === false || payload.status === "invalid") {
          status = "rejected";
          reviewerNote = "Certalyx registry did not confirm this certificate ID.";
        } else if (payload.valid === true || payload.status === "valid") {
          reviewerNote = "Certalyx registry confirmed the ID; authorized admin must still independently verify that the holder matches the applicant before access is granted.";
        } else {
          reviewerNote = "Certalyx registry response was inconclusive; authorized admin review is required.";
        }
      } else {
        reviewerNote = "Certalyx registry is unavailable; authorized admin review is required.";
      }
    } catch {
      reviewerNote = "Certalyx registry could not be reached; authorized admin review is required.";
    }
    const { error: updateError } = await db.from("gamdir_verifications").update({ status, reviewer_note: reviewerNote }).eq("id", verificationId).eq("user_id", userId).eq("status", "pending");
    if (updateError) redirect("/dashboard/verify?error=save");
  }

  redirect(`/dashboard/verify?submitted=${status}`);
}
