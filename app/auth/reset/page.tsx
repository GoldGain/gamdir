import type { Metadata } from "next";
import Link from "next/link";
import { adminDb } from "@/lib/db";
import { hashAuthToken, isValidRawAuthToken } from "@/lib/auth-email";
import { completeGamdirPasswordReset } from "./actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token = "", error: formError } = await searchParams;
  let valid = false;
  let unavailable = false;
  if (isValidRawAuthToken(token)) {
    try {
      const { data, error } = await adminDb().rpc("check_gamdir_auth_token", {
        p_token_hash: hashAuthToken(token),
        p_token_type: "password_reset",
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
        <p className="mt-8 font-mono text-[10px] uppercase tracking-[.18em] text-[#7eb6ff]">Account recovery</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Choose a new password.</h1>
        {valid ? <>
          <p className="mt-3 text-sm leading-6 text-slate-400">Use at least 12 characters. This reset link is single-use and expires one hour after it was issued.</p>
          {formError === "password" && <p role="alert" className="mt-4 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs text-amber-50">Use a password that is 12–200 characters long.</p>}
          {formError === "mismatch" && <p role="alert" className="mt-4 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs text-amber-50">The two password entries do not match.</p>}
          {formError === "invalid" && <p role="alert" className="mt-4 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs text-amber-50">This link is no longer valid. Request a fresh reset email.</p>}
          {formError === "rate" && <p role="alert" className="mt-4 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs text-amber-50">Too many reset attempts. Wait before trying this link again.</p>}
          {formError === "unavailable" && <p role="alert" className="mt-4 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs text-rose-100">Password reset is temporarily unavailable. Please retry in a moment.</p>}
          <form action={completeGamdirPasswordReset} className="mt-6 space-y-4">
            <input type="hidden" name="token" value={token} />
            <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">New password</span><input name="password" type="password" required minLength={12} maxLength={200} autoComplete="new-password" className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
            <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">Confirm password</span><input name="password_confirmation" type="password" required minLength={12} maxLength={200} autoComplete="new-password" className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
            <button type="submit" className="w-full rounded-full bg-[#4f8cff] px-5 py-3.5 text-sm font-semibold text-[#07101a] transition hover:bg-[#74a8ff]">Update password</button>
          </form>
        </> : unavailable ? <p role="alert" className="mt-4 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs leading-5 text-rose-100">We could not check this link right now. Please retry in a moment.</p> : <>
          <p role="alert" className="mt-4 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">This password-reset link is missing, expired, or already used.</p>
          <Link href="/forgot-password" className="mt-5 inline-flex text-sm text-[#8ab8ff] hover:underline">Request a new reset email</Link>
        </>}
        <p className="mt-6 text-sm text-slate-400"><Link href="/login" className="text-[#8ab8ff] hover:underline">Back to sign in</Link></p>
      </section>
    </main>
  );
}
