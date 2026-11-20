import type { Metadata } from "next";
import Link from "next/link";
import { createAccount } from "./actions";
import { AuthField, AuthShell } from "@/components/auth-shell";

export const metadata: Metadata = { title: "Create your account", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string }> }) {
  const { error, sent } = await searchParams;
  return <AuthShell mode="signup"><div className="max-w-lg">
    <p className="font-mono text-[10px] font-medium uppercase tracking-[.2em] text-[#26d6c2]">Official account registration</p>
    <h1 className="mt-4 text-4xl font-semibold tracking-[-.055em] sm:text-5xl">Start with a clear path.</h1>
    <p className="mt-4 max-w-md text-sm leading-6 text-slate-400">Create your free Gamdir account. We’ll confirm your email first, then guide you through the qualification process.</p>
    {sent === "1" && <div role="status" className="mt-7 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.07] px-4 py-3 text-xs leading-5 text-[#b7f2e9]"><p className="font-semibold text-white">Check your inbox.</p><p className="mt-1">If the address can receive a confirmation, a one-time link has been sent. Check spam if it does not arrive shortly. <Link href="/resend-confirmation" className="font-medium text-white underline underline-offset-4">Request another link</Link>.</p></div>}
    {error === "invalid" && <p role="alert" className="mt-7 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">Use a valid email address and a password with at least 12 characters.</p>}
    {error === "rate" && <p role="alert" className="mt-7 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">Registration attempts are temporarily limited. Please wait before trying again.</p>}
    {error === "profile" && <p role="alert" className="mt-7 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs leading-5 text-rose-100">Your account could not be initialized. Please contact the site owner before retrying.</p>}
    {error === "unavailable" && <p role="alert" className="mt-7 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs leading-5 text-rose-100">Registration is temporarily unavailable. Please try again later.</p>}
    <form action={createAccount} className="mt-8 space-y-5 rounded-2xl border border-white/[.08] bg-white/[.025] p-5 shadow-2xl shadow-black/10 sm:p-7">
      <AuthField label="Email address" name="email" type="email" required autoComplete="email" maxLength={254} placeholder="you@example.com" />
      <AuthField label="Create password" name="password" type="password" required autoComplete="new-password" minLength={12} maxLength={200} hint="Use at least 12 characters. A unique password is strongly recommended." />
      <button type="submit" className="w-full rounded-xl bg-[#26d6c2] px-5 py-3.5 text-sm font-semibold text-[#071716] shadow-[0_12px_30px_-16px_rgba(38,214,194,.95)] transition hover:bg-[#75eee1]">Create free account <span className="ml-1.5">↗</span></button>
      <p className="text-center text-[11px] leading-5 text-slate-500">By creating an account, you agree to confirm your email and follow Gamdir’s qualification rules. Account creation does not guarantee work or paid access.</p>
    </form>
    <p className="mt-6 text-sm text-slate-400">Already have an account? <Link href="/login" className="font-medium text-[#9cc2ff] hover:underline">Sign in</Link></p>
  </div></AuthShell>;
}
