import type { Metadata } from "next";
import Link from "next/link";
import { createAccount } from "./actions";
import { AuthField, AuthShell } from "@/components/auth-shell";
import { PasswordField } from "@/components/password-field";

export const metadata: Metadata = { title: "Create your account", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string; ref?: string }> }) {
  const { error, sent, ref } = await searchParams;
  return <AuthShell mode="signup" showAccountSwitch={!sent}><div className="max-w-lg">
    <p className="font-mono text-[10px] font-medium uppercase tracking-[.2em] text-[#26d6c2]">Official account registration</p>
    <h1 className="mt-4 text-4xl font-semibold tracking-[-.055em] sm:text-5xl">Start with a clear path.</h1>
    <p className="mt-4 max-w-md text-sm leading-6 text-slate-400">Create your free Gamdir account. We’ll confirm your email first, then guide you through the qualification process.</p>
    {sent === "1" && <div role="status" className="mt-8 rounded-2xl border border-[#26d6c2]/30 bg-[linear-gradient(145deg,rgba(38,214,194,.12),rgba(79,140,255,.06))] p-6 shadow-2xl shadow-[#26d6c2]/[.06] sm:p-8"><div className="grid h-12 w-12 place-items-center rounded-full border border-[#26d6c2]/40 bg-[#26d6c2]/15 text-xl text-[#75eee1]" aria-hidden="true">✓</div><p className="mt-6 font-mono text-[10px] uppercase tracking-[.18em] text-[#75eee1]">One last step</p><h2 className="mt-3 text-2xl font-semibold tracking-[-.04em] text-white">Confirm your email to continue.</h2><p className="mt-3 text-sm leading-6 text-slate-300">We’ve sent a confirmation link to your email address. Open it to activate your Gamdir account and continue to the qualification process.</p><div className="mt-6 space-y-3 border-t border-white/10 pt-5 text-xs leading-5 text-slate-400"><p><span className="font-medium text-slate-200">Didn’t see it?</span> Check your spam or promotions folder.</p><p>The link is one-time use. You do not need to sign in until your email has been confirmed.</p></div><Link href="/resend-confirmation" className="mt-7 inline-flex rounded-xl border border-white/15 px-4 py-3 text-xs font-medium text-white transition hover:border-[#7eb6ff]/60 hover:bg-white/[.05]">Resend confirmation email</Link></div>}
    {error === "invalid" && <p role="alert" className="mt-7 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">Use a valid email address and a password with at least 12 characters.</p>}
    {error === "mismatch" && <p role="alert" className="mt-7 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">Your passwords do not match. Enter the same password in both fields.</p>}
    {error === "rate" && <p role="alert" className="mt-7 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">Registration attempts are temporarily limited. Please wait before trying again.</p>}
    {error === "profile" && <p role="alert" className="mt-7 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs leading-5 text-rose-100">Your account could not be initialized. Please contact the site owner before retrying.</p>}
    {error === "unavailable" && <p role="alert" className="mt-7 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs leading-5 text-rose-100">Registration is temporarily unavailable. Please try again later.</p>}
    {!sent && <form action={createAccount} className="mt-8 space-y-5 rounded-2xl border border-white/[.08] bg-white/[.025] p-5 shadow-2xl shadow-black/10 sm:p-7">
      <AuthField label="Email address" name="email" type="email" required autoComplete="email" maxLength={254} placeholder="you@example.com" />
      <PasswordField label="Create password" name="password" required autoComplete="new-password" minLength={12} maxLength={200} hint="Use at least 12 characters. A unique password is strongly recommended." />
      <PasswordField label="Confirm password" name="confirmPassword" required autoComplete="new-password" minLength={12} maxLength={200} hint="Re-enter your password so we can confirm it was typed correctly." />
      <AuthField label="Referral code (optional)" name="referral_code" type="text" defaultValue={ref?.slice(0, 40) ?? ""} autoComplete="off" maxLength={40} placeholder="e.g. GDREF-ABC123" hint="Optional. If someone invited you, enter their code to help us attribute the referral. Leaving this blank never blocks registration and it does not bypass qualification." />
      <button type="submit" className="w-full rounded-xl bg-[#26d6c2] px-5 py-3.5 text-sm font-semibold text-[#071716] shadow-[0_12px_30px_-16px_rgba(38,214,194,.95)] transition hover:bg-[#75eee1]">Create free account <span className="ml-1.5">↗</span></button>
      <p className="text-center text-[11px] leading-5 text-slate-500">By creating an account, you agree to confirm your email and follow Gamdir’s qualification rules. Account creation does not guarantee work or paid access.</p>
    </form>}
    {!sent && <p className="mt-6 text-sm text-slate-400">Already have an account? <Link href="/login" className="font-medium text-[#9cc2ff] hover:underline">Sign in</Link></p>}
  </div></AuthShell>;
}
