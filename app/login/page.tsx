import type { Metadata } from "next";
import Link from "next/link";
import { signIn } from "./actions";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; message?: string }> }) {
  const { error, message } = await searchParams;
  return (
    <main className="grid min-h-screen bg-[#080e17] text-white lg:grid-cols-2">
      <section className="flex items-center justify-center px-5 py-14 sm:px-8">
        <div className="w-full max-w-sm">
          <Link href="/" className="text-sm font-semibold tracking-[-.03em]">gamdir</Link>
          <p className="mt-8 font-mono text-[10px] uppercase tracking-[.18em] text-[#7eb6ff]">Contributor access</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Sign in.</h1>
          <p className="mt-2 text-sm text-slate-400">Use the confirmed email address and password on your account.</p>
          {error === "rate" ? <p role="alert" className="mt-5 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs text-amber-50">Too many sign-in attempts. Wait before trying again.</p> : error && <p role="alert" className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs text-rose-100">Email or password is incorrect, or sign-in is temporarily unavailable.</p>}
          {message === "confirm" && <p role="status" className="mt-5 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs leading-5 text-amber-50">Confirm your email before signing in. If the address is eligible, a one-time link has been sent. Check your inbox or <Link href="/resend-confirmation" className="underline">request a new link</Link>.</p>}
          {message === "confirmed" && <p role="status" className="mt-5 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.07] px-4 py-3 text-xs text-[#b7f2e9]">Your email is confirmed. Sign in to continue.</p>}
          {message === "confirm-invalid" && <p role="alert" className="mt-5 rounded-xl border border-amber-200/20 bg-amber-200/[.06] px-4 py-3 text-xs text-amber-50">That confirmation link is invalid or expired. <Link href="/resend-confirmation" className="underline">Request another</Link>.</p>}
          {message === "reset-complete" && <p role="status" className="mt-5 rounded-xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.07] px-4 py-3 text-xs text-[#b7f2e9]">Your password was updated. Sign in with your new password.</p>}
          <form action={signIn} className="mt-6 space-y-4">
            <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">Email</span><input name="email" type="email" required autoComplete="email" maxLength={254} className="mt-2 w-full rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
            <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">Password</span><input name="password" type="password" required autoComplete="current-password" maxLength={200} className="mt-2 w-full rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
            <div className="text-right text-xs"><Link href="/forgot-password" className="text-[#8ab8ff] hover:underline">Forgot password?</Link></div>
            <button type="submit" className="w-full rounded-full bg-[#4f8cff] px-5 py-3.5 text-sm font-semibold text-[#07101a] transition hover:bg-[#74a8ff]">Sign in</button>
          </form>
          <p className="mt-5 text-sm text-slate-400">No account? <Link href="/signup" className="text-[#8ab8ff] hover:underline">Apply to join</Link></p>
          <p className="mt-4 text-[11px] text-slate-500">No platform fees or referral earnings.</p>
        </div>
      </section>
      <aside className="relative hidden border-l border-white/[.07] bg-[#0c1420] lg:flex lg:items-end lg:p-14"><div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(79,140,255,.16),transparent_34%)]"/><div className="relative max-w-md"><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#26d6c2]">Verified contributors</p><h2 className="mt-5 text-3xl font-semibold leading-tight tracking-[-.04em]">Clear criteria. Honest task status.</h2><p className="mt-4 text-sm leading-7 text-slate-400">Browse the marketplace after signing in. Opening tasks requires approved documents followed by an approved assessment. The current catalog is unpaid practice content.</p></div></aside>
    </main>
  );
}
