import type { Metadata } from "next";
import Link from "next/link";
import { requestPasswordReset } from "./actions";

export const metadata: Metadata = {
  title: "Forgot password",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080e17] px-5 py-12 text-white">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101b2b] p-6 sm:p-8">
        <Link href="/" className="text-sm font-semibold tracking-[-.03em]">gamdir</Link>
        <p className="mt-8 font-mono text-[10px] uppercase tracking-[.18em] text-[#7eb6ff]">Account recovery</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Reset your password.</h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">Enter the email on your account. If an eligible account exists, we’ll send a one-time link that expires after one hour.</p>
        {sent === "1" && <p role="status" className="mt-5 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.07] px-4 py-3 text-xs leading-5 text-[#b7f2e9]">If an eligible Gamdir account exists for that address, a password-reset email is on its way. Check your inbox and spam folder.</p>}
        <form action={requestPasswordReset} className="mt-6 space-y-4">
          <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">Email</span><input name="email" type="email" required maxLength={254} autoComplete="email" className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b1523] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
          <button type="submit" className="w-full rounded-full bg-[#4f8cff] px-5 py-3.5 text-sm font-semibold text-[#07101a] transition hover:bg-[#74a8ff]">Send reset link</button>
        </form>
        <p className="mt-6 text-sm text-slate-400"><Link href="/login" className="text-[#8ab8ff] hover:underline">Back to sign in</Link></p>
      </section>
    </main>
  );
}
