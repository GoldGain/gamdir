import Link from "next/link";
import { signIn } from "./actions";

export const metadata = { title: "Sign in — Gamdir" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;

  return (
    <main className="grid min-h-screen bg-white lg:grid-cols-2">
      <section className="flex items-center justify-center px-5 py-16">
        <div className="w-full max-w-sm">
          <Link href="/" className="text-[15px] font-semibold tracking-tight">
            gam<span className="text-[#0b5fff]">dir</span>
          </Link>
          <h1 className="mt-8 text-[28px] font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1 text-[13px] text-slate-600">Use the email you registered with.</p>

          {error && (
            <p className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
              Email or password is incorrect.
            </p>
          )}

          <form action={signIn} className="mt-6 space-y-4">
            <label className="block">
              <span className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Email</span>
              <input name="email" type="email" required autoComplete="email"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-[14px] outline-none focus:border-[#0b5fff]" />
            </label>
            <label className="block">
              <span className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Password</span>
              <input name="password" type="password" required autoComplete="current-password"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-[14px] outline-none focus:border-[#0b5fff]" />
            </label>
            <button type="submit"
              className="w-full rounded-full bg-[#0b5fff] px-4 py-3 text-[14px] font-medium text-white hover:bg-[#0a54e0]">
              Sign in
            </button>
          </form>

          <p className="mt-5 text-[13px] text-slate-600">
            No account? <Link href="/signup" className="text-[#0b5fff] hover:underline">Apply to join</Link>
          </p>
        </div>
      </section>

      <aside className="hidden bg-gradient-to-br from-[#0b5fff] via-[#0a7bff] to-[#00c2a8] lg:block">
        <div className="flex h-full flex-col justify-between p-12 text-white">
          <p className="text-[12px] uppercase tracking-[0.22em] text-white/70">Gamdir</p>
          <div>
            <p className="text-[30px] font-semibold leading-tight">Verified professionals only.</p>
            <p className="mt-3 max-w-xs text-[14px] leading-relaxed text-white/85">
              Every account is reviewed before tasks unlock. Quality is the product.
            </p>
          </div>
          <p className="text-[11px] text-white/70">Paid per completed task, in USD.</p>
        </div>
      </aside>
    </main>
  );
}
