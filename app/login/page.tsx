import Link from "next/link";
import { signIn } from "./actions";

export const metadata = { title: "Sign in — Gamdir" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="grid min-h-screen bg-[#080e17] text-white lg:grid-cols-2">
      <section className="flex items-center justify-center px-5 py-14 sm:px-8">
        <div className="w-full max-w-sm">
          <Link href="/" className="text-sm font-semibold tracking-[-.03em]">gamdir</Link>
          <p className="mt-8 font-mono text-[10px] uppercase tracking-[.18em] text-[#7eb6ff]">Contributor access</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Sign in.</h1>
          <p className="mt-2 text-sm text-slate-400">Use the email you registered with.</p>
          {error && <p className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs text-rose-100">Email or password is incorrect.</p>}
          <form action={signIn} className="mt-6 space-y-4">
            <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">Email</span><input name="email" type="email" required autoComplete="email" maxLength={254} className="mt-2 w-full rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
            <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">Password</span><input name="password" type="password" required autoComplete="current-password" maxLength={200} className="mt-2 w-full rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
            <button type="submit" className="w-full rounded-full bg-[#4f8cff] px-5 py-3.5 text-sm font-semibold text-[#07101a] transition hover:bg-[#74a8ff]">Sign in</button>
          </form>
          <p className="mt-5 text-sm text-slate-400">No account? <Link href="/signup" className="text-[#8ab8ff] hover:underline">Apply to join</Link></p>
          <p className="mt-4 text-[11px] text-slate-500">No platform fees or referral earnings.</p>
        </div>
      </section>
      <aside className="relative hidden border-l border-white/[.07] bg-[#0c1420] lg:flex lg:items-end lg:p-14"><div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(79,140,255,.16),transparent_34%)]"/><div className="relative max-w-md"><p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#26d6c2]">Verified contributors</p><h2 className="mt-5 text-3xl font-semibold leading-tight tracking-[-.04em]">Clear criteria. Honest task status.</h2><p className="mt-4 text-sm leading-7 text-slate-400">Your account reaches the task board only after a credential is verified or the assessment is passed. The current catalog is sample content, not paid client work.</p></div></aside>
    </main>
  );
}
