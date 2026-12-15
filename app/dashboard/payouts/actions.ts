"use server";

import { redirect } from "next/navigation";
import { adminDb } from "@/lib/db";
import { encryptPayoutDetails } from "@/lib/payout-crypto";
import { currentUserId } from "@/lib/session";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function field(formData: FormData, name: string, maxLength: number) {
  return String(formData.get(name) ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, maxLength);
}

export async function savePayoutMethod(formData: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");

  const methodType = field(formData, "method_type", 20);
  let details: Record<string, string>;
  if (methodType === "Wise") {
    const wiseEmail = field(formData, "wise_email", 254).toLowerCase();
    const fullName = field(formData, "wise_full_name", 150);
    if (!EMAIL_PATTERN.test(wiseEmail) || fullName.length < 2) redirect("/dashboard/payouts?error=invalid_method");
    details = { wise_email: wiseEmail, full_name: fullName };
  } else if (methodType === "Bank") {
    const bankName = field(formData, "bank_name", 120);
    const accountNumber = field(formData, "account_number", 34);
    const accountName = field(formData, "account_name", 150);
    const branchSwift = field(formData, "branch_swift", 35);
    if (
      bankName.length < 2 || !/^[A-Za-z0-9 -]{4,34}$/.test(accountNumber) || accountName.length < 2 ||
      !/^[A-Za-z0-9 /-]{2,35}$/.test(branchSwift)
    ) redirect("/dashboard/payouts?error=invalid_method");
    details = { bank_name: bankName, account_number: accountNumber, account_name: accountName, branch_swift: branchSwift };
  } else if (methodType === "Airtm") {
    const airtmEmail = field(formData, "airtm_email", 254).toLowerCase();
    if (!EMAIL_PATTERN.test(airtmEmail)) redirect("/dashboard/payouts?error=invalid_method");
    details = { airtm_email: airtmEmail };
  } else if (methodType === "Binance Pay (USDT)") {
    // Never strip characters or truncate a destination into a different account.
    const rawDestination = formData.get("binance_id_or_email");
    const binanceIdOrEmail = typeof rawDestination === "string" ? rawDestination.trim() : "";
    if (binanceIdOrEmail.length > 254 || /[\u0000-\u001f\u007f]/.test(binanceIdOrEmail) ||
      !(/^[0-9]{3,254}$/.test(binanceIdOrEmail) || EMAIL_PATTERN.test(binanceIdOrEmail))) redirect("/dashboard/payouts?error=invalid_method");
    details = { binance_id_or_email: binanceIdOrEmail.includes("@") ? binanceIdOrEmail.toLowerCase() : binanceIdOrEmail };
  } else {
    redirect("/dashboard/payouts?error=invalid_method");
  }

  if (!process.env.GAMDIR_PAYOUT_ENCRYPTION_KEY) redirect("/dashboard/payouts?error=configuration");
  let encryptedDetails;
  try {
    encryptedDetails = encryptPayoutDetails(details);
  } catch {
    redirect("/dashboard/payouts?error=configuration");
  }

  const { error } = await adminDb().from("gamdir_payout_methods").upsert({
    user_id: userId,
    method_type: methodType,
    details: encryptedDetails,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) redirect("/dashboard/payouts?error=save_method");
  redirect("/dashboard/payouts?saved=method");
}

export async function requestPayout(formData: FormData) {
  const userId = await currentUserId();
  if (!userId) redirect("/login");
  const amountText = field(formData, "amount_usd", 16);
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(amountText)) redirect("/dashboard/payouts?error=amount");
  const [whole, fraction = ""] = amountText.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents <= 0) redirect("/dashboard/payouts?error=amount");
  const amount = `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

  // Do not rely on a previously rendered form or on legacy tier-only RPC guards.
  const db = adminDb();
  let qualification;
  try {
    qualification = await db.rpc("gamdir_qualification_is_complete", { p_user_id: userId });
  } catch {
    redirect("/dashboard/payouts?error=request");
  }
  if (qualification.error || typeof qualification.data !== "boolean") redirect("/dashboard/payouts?error=request");
  if (qualification.data !== true) redirect("/dashboard/payouts?error=qualification");

  const { error } = await db.rpc("create_gamdir_payout_request", {
    p_user_id: userId,
    p_amount: amount,
  });
  if (error) {
    const message = error.message ?? "";
    if (message.includes("payout_qualification_required")) redirect("/dashboard/payouts?error=qualification");
    if (message.includes("payout_method_required")) redirect("/dashboard/payouts?error=method_required");
    if (message.includes("payout_insufficient_available_balance")) redirect("/dashboard/payouts?error=balance");
    if (message.includes("payout_wednesday_only")) redirect("/dashboard/payouts?error=wednesday");
    if (message.includes("payout_one_per_wednesday")) redirect("/dashboard/payouts?error=one_per_wednesday");
    if (message.includes("payout_account_inactive")) redirect("/login?error=credentials");
    redirect("/dashboard/payouts?error=request");
  }
  redirect("/dashboard/payouts?updated=requested");
}
