import Link from "next/link";

export default function NotFound() {
  return <main id="main-content" className="grid min-h-screen place-items-center bg-[#080e17] px-6 text-white"><section className="w-full max-w-md text-center"><p className="font-mono text-[10px] uppercase tracking-[.2em] text-[#7eb6ff]">404 / Not found</p><h1 className="mt-4 text-4xl font-semibold tracking-[-.04em]">That page moved.</h1><p className="mt-4 text-sm leading-6 text-slate-400">The link may be outdated, or this workspace item is no longer available.</p><div className="mt-7 flex flex-wrap justify-center gap-3"><Link href="/" className="rounded-lg bg-[#4f8cff] px-4 py-3 text-sm font-semibold text-[#07101a]">Go to Gamdir</Link><Link href="/login" className="rounded-lg border border-white/15 px-4 py-3 text-sm text-slate-200">Sign in</Link></div></section></main>;
}
