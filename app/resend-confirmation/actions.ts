"use server";

import { after } from "next/server";
import { redirect } from "next/navigation";
import { sendGamdirAuthEmailForAddress } from "@/lib/auth-email";
import { enforceAuthRateLimit, requestIpBucketValue, type AuthRateSubject } from "@/lib/auth-rate-limit";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function resendGamdirConfirmation(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  try {
    const ip = await requestIpBucketValue();
    if (ip) {
      const subjects: AuthRateSubject[] = [{ kind: "ip", value: ip, limit: 30, windowSeconds: 3600, blockSeconds: 3600 }];
      if (EMAIL_PATTERN.test(email)) subjects.push({ kind: "email", value: email, limit: 3, windowSeconds: 3600, blockSeconds: 3600 });
      const rate = await enforceAuthRateLimit("confirmation_resend", subjects);
      if (rate === "allowed" && EMAIL_PATTERN.test(email)) {
        after(async () => {
          await sendGamdirAuthEmailForAddress(email, "email_confirmation");
        });
      }
    }
  } catch {
    // Keep results identical for unknown accounts and delivery/database failures.
  }
  redirect("/resend-confirmation?sent=1");
}
