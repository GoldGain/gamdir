import Link from "next/link";

export function RejectionBanner({ reason, href = "/dashboard/verify" }: { reason: string; href?: string }) {
  return (
    <div role="alert" className="rounded-xl border border-rose-400/40 bg-rose-500/[.09] p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-rose-400/15 text-sm font-semibold text-rose-200">!</span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-rose-50">Action Required: Your documents were rejected.</p>
          <p className="mt-1.5 break-words text-sm leading-6 text-rose-100/90">Reason: {reason}</p>
          <p className="mt-1 text-sm leading-6 text-rose-100/90">Please re-upload.</p>
          <Link href={href} className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-rose-100 px-3.5 py-2 text-xs font-semibold text-[#3a0a10] transition hover:bg-white">Re-upload documents →</Link>
        </div>
      </div>
    </div>
  );
}
