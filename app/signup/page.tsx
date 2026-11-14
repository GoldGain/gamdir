import Link from "next/link";
import { createAccount } from "./actions";

export const metadata = { title: "Create an account — Gamdir" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="grid min-h-screen bg-[#080e17] text-white lg:grid-cols-2">
      <section className="flex items-center justify-center px-5 py-14 sm:px-8">
        <div className="w-full max-w-sm">
          <Link href="/" className="text-sm font-semibold tracking-[-.03em]">gamdir</Link>
          <p className="mt-8 font-mono text-[10px] uppercase tracking-[.18em] text-[#7eb6ff]">Contributor application</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Create your account.</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">A free account begins the qualification process. Task access unlocks only after a verified credential or a passing assessment.</p>
          {error === "exists" && <p className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs text-rose-100">That email may already be registered. Try signing in.</p>}
          {error === "invalid" && <p className="mt-5 rounded-xl border border-amber-300/20 bg-amber-300/10 px-4 py-3 text-xs text-amber-100">Enter a valid email and a password of 12–200 characters.</p>}
          {error === "profile" && <p className="mt-5 rounded-xl border border-rose-300/20 bg-rose-300/10 px-4 py-3 text-xs text-rose-100">The account profile could not be initialized. Contact the administrator before retrying.</p>}
          <form action={createAccount} className="mt-6 space-y-4">
            <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">Email</span><input name="email" type="email" required autoComplete="email" maxLength={254} className="mt-2 w-full rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /></label>
            <label className="block"><span className="text-[11px] uppercase tracking-[.12em] text-slate-400">Password</span><input name="password" type="password" required minLength={12} maxLength={200} autoComplete="new-password" className="mt-2 w-full rounded-xl border border-white/10 bg-[#101b2b] px-4 py-3 text-sm text-white outline-none focus:border-[#4f8cff]" /><span className="mt-2 block text-[11px] text-slate-500">Use at least 12 characters.</span></label>
            <button type="submit" className="w-full rounded-full bg-[#4f8cff] px-5 py-3.5 text-sm font-semibold text-[#07101a] transition hover:bg-[#74a8ff]">Create free account <span className="ml-1.5">↗</span></button>
          </form>
          <p className="mt-5 text-xs text-slate-500">No signup fee. No referral program. No hidden charges.</p>
          <p className="mt-6 text-sm text-slate-400">Already registered? <Link href="/login" className="text-[#8ab8ff] hover:underline">Sign in</Link></p>
        </div>
      </section>
      <aside className="relative hidden overflow-hidden border-l border-white/[.07] bg-[#0c1420] lg:flex lg:items-end lg:p-14">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_78%_20%,rgba(79,140,255,.19),transparent_35%),radial-gradient(circle_at_14%_88%,rgba(38,214,194,.09),transparent_42%)]" />
        <div className="relative max-w-lg"><p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">The bar is the product</p><h2 className="mt-5 text-3xl font-semibold leading-tight tracking-[-.04em]">A signal of precision. Not an invitation to pay.</h2><p className="mt-4 text-sm leading-7 text-slate-400">Qualification is free. No referral system or invite earnings. Sample briefs are clearly labeled and do not imply an available paid assignment.</p><div className="mt-10 flex gap-5 border-t border-white/10 pt-5 font-mono text-[10px] text-slate-500"><span>10 applied tasks</span><span>90% to pass</span><span>24h retake wait</span></div></div>
      </aside>
    </main>
  );
}
