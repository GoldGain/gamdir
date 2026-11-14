import type { Metadata } from "next";
import Link from "next/link";
import { adminDb } from "@/lib/db";
import { hashAuthToken, isValidRawAuthToken } from "@/lib/auth-email";
import { confirmGamdirEmail } from "./actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = {
  title: "Confirm your email",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default async function ConfirmEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  let valid = false;
  let unavailable = false;
  if (isValidRawAuthToken(token)) {
    try {
      const { data, error } = await adminDb().rpc("check_gamdir_auth_token", {
        p_token_hash: hashAuthToken(token),
        p_token_type: "email_confirmation",
      });
      valid = !error && data === true;
      unavailable = !!error;
    } catch {
      unavailable = true;
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080e17] px-5 py-12 text-white">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8">
        <Link href="/" className="text-sm font-semibold tracking-[-.03em]">gamdir</Link>
        <p className="mt-8 font-mono text-[10px] uppercase tracking-[.18em] text-[#7eb6ff]">Email confirmation</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Confirm your Gamdir email.</h1>
        {valid ? <>
          <p className="mt-3 text-sm leading-6 text-slate-400">This one-time link is valid. Confirm below to activate your account and continue to your dashboard.</p>
          <form action={confirmGamdirEmail} className="mt-6"><input type="hidden" name="token" value={token} /><button type="submit" className="w-full rounded-full bg-[#26d6c2] px-5 py-3.5 text-sm font-semibold text-[#07101a] transition hover:bg-[#7ce7da]">Confirm email and continue</button></form>
          <p className="mt-4 text-[11px] leading-5 text-slate-500">The page view does not consume your link. This extra confirmation protects you from automated email-link scanners.</p>
        </> : unavailable ? <>
          <p role="alert" className="mt-4 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs leading-5 text-rose-100">We could not check this link right now. Please retry in a moment.</p>
        </> : <>
          <p role="alert" className="mt-4 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">This confirmation link is missing, expired, or already used. Request a new one to continue.</p>
          <Link href="/resend-confirmation" className="mt-5 inline-flex text-sm text-[#8ab8ff] hover:underline">Request a new confirmation email</Link>
        </>}
      </section>
    </main>
  );
}
