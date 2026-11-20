import type { Metadata } from "next";
import Link from "next/link";
import { signIn } from "./actions";
import { AuthField, AuthShell } from "@/components/auth-shell";
import { PasswordField } from "@/components/password-field";

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; message?: string }> }) {
  const { error, message } = await searchParams;
  return <AuthShell mode="login"><div className="max-w-lg">
    <p className="font-mono text-[10px] font-medium uppercase tracking-[.2em] text-[#7eb6ff]">Secure contributor access</p>
    <h1 className="mt-4 text-4xl font-semibold tracking-[-.055em] sm:text-5xl">Welcome back.</h1>
    <p className="mt-4 max-w-md text-sm leading-6 text-slate-400">Sign in to continue to your Gamdir workspace. Use the email address you confirmed when creating your account.</p>
    {error === "rate" ? <p role="alert" className="mt-7 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">Too many sign-in attempts. Please wait before trying again.</p> : error === "unavailable" ? <p role="alert" className="mt-7 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs leading-5 text-rose-100">Sign-in is temporarily unavailable. Please try again later.</p> : error && <p role="alert" className="mt-7 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs leading-5 text-rose-100">Email or password is incorrect, or sign-in is temporarily unavailable.</p>}
    {message === "confirm" && <p role="status" className="mt-7 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">Confirm your email before signing in. If the address is eligible, a one-time link has been sent. Check your inbox or <Link href="/resend-confirmation" className="font-medium text-white underline underline-offset-4">request a new link</Link>.</p>}
    {message === "confirmed" && <p role="status" className="mt-7 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.07] px-4 py-3 text-xs leading-5 text-[#b7f2e9]">Your email is confirmed. Sign in to continue.</p>}
    {message === "confirm-invalid" && <p role="alert" className="mt-7 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs text-amber-50">That confirmation link is invalid or expired. <Link href="/resend-confirmation" className="font-medium text-white underline underline-offset-4">Request another</Link>.</p>}
    {message === "reset-complete" && <p role="status" className="mt-7 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.07] px-4 py-3 text-xs text-[#b7f2e9]">Your password was updated. Sign in with your new password.</p>}
    <form action={signIn} className="mt-8 space-y-5 rounded-2xl border border-white/[.08] bg-white/[.025] p-5 shadow-2xl shadow-black/10 sm:p-7">
      <AuthField label="Email address" name="email" type="email" required autoComplete="email" maxLength={254} placeholder="you@example.com" />
      <PasswordField label="Password" name="password" required autoComplete="current-password" maxLength={200} />
      <div className="flex justify-end"><Link href="/forgot-password" className="text-xs font-medium text-[#9cc2ff] underline-offset-4 hover:underline">Forgot password?</Link></div>
      <button type="submit" className="w-full rounded-xl bg-[#4f8cff] px-5 py-3.5 text-sm font-semibold text-[#07101a] shadow-[0_12px_30px_-16px_rgba(79,140,255,.95)] transition hover:bg-[#78aaff]">Sign in securely <span className="ml-1.5">↗</span></button>
      <p className="text-center text-[11px] leading-5 text-slate-500">By continuing, you agree to use the workspace only for your own account and approved activity.</p>
    </form>
    <p className="mt-6 text-sm text-slate-400">New to Gamdir? <Link href="/signup" className="font-medium text-[#9cc2ff] hover:underline">Create a free account</Link></p>
  </div></AuthShell>;
}
