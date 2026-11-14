import { adminDb } from "@/lib/db";

function unavailableMessage(compact: boolean) {
  return <p role="status" className={`rounded-2xl border border-white/10 bg-[#101b2b] ${compact ? "p-4 text-xs" : "p-5 text-sm"} leading-6 text-slate-400`}>Current work availability could not be confirmed right now. Check the contributor board before relying on a task listing; sample briefs are not paid assignments.</p>;
}

export async function CurrentAvailability({ compact = false }: { compact?: boolean }) {
  try {
    const db = adminDb();
    const [live, sample] = await Promise.all([
      db.from("gamdir_tasks").select("id", { count: "exact", head: true }).eq("status", "open").eq("is_sample", false),
      db.from("gamdir_tasks").select("id", { count: "exact", head: true }).eq("is_sample", true),
    ]);

    if (live.error || sample.error || live.count === null || sample.count === null) return unavailableMessage(compact);

    return (
      <div className={`rounded-2xl border ${live.count > 0 ? "border-[#26d6c2]/25 bg-[#26d6c2]/[.05]" : "border-amber-200/20 bg-amber-200/[.05]"} ${compact ? "p-4" : "p-5 sm:p-7"}`}>
        <p className={`font-mono uppercase tracking-[.14em] ${compact ? "text-[9px]" : "text-[10px]"} ${live.count > 0 ? "text-[#70e4d5]" : "text-amber-100"}`}>Verified work status</p>
        <p className={`mt-2 font-semibold ${compact ? "text-sm" : "text-lg"} ${live.count > 0 ? "text-white" : "text-amber-50"}`}>
          {live.count > 0 ? `${live.count} open non-sample listing${live.count === 1 ? "" : "s"}` : "No open live client listings currently"}
        </p>
        <p className={`mt-2 leading-6 ${compact ? "text-[11px]" : "text-sm"} ${live.count > 0 ? "text-slate-300" : "text-amber-50/70"}`}>
          {sample.count} sample {sample.count === 1 ? "brief is" : "briefs are"} available for practice only. Samples are not paid work. Country eligibility and terms must be checked on each verified live listing.
        </p>
      </div>
    );
  } catch {
    return unavailableMessage(compact);
  }
}
