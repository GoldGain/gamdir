import { adminDb } from "@/lib/db";

function unavailableMessage(compact: boolean) {
  return <p role="status" className={`rounded-2xl border border-white/10 bg-[#101b2b] ${compact ? "p-4 text-xs" : "p-5 text-sm"} leading-6 text-slate-400`}>Training-task availability could not be confirmed right now. Please check the contributor board again shortly.</p>;
}

export async function CurrentAvailability({ compact = false }: { compact?: boolean }) {
  try {
    const { count, error } = await adminDb()
      .from("gamdir_tasks")
      .select("id", { count: "exact", head: true })
      .eq("status", "open")
      .eq("is_sample", false);

    if (error || count === null) return unavailableMessage(compact);

    return (
      <div className={`rounded-2xl border border-[#26d6c2]/25 bg-[#26d6c2]/[.05] ${compact ? "p-4" : "p-5 sm:p-7"}`}>
        <p className={`font-mono uppercase tracking-[.14em] text-[#70e4d5] ${compact ? "text-[9px]" : "text-[10px]"}`}>Gamdir model-training program</p>
        <p className={`mt-2 font-semibold text-white ${compact ? "text-sm" : "text-lg"}`}>Active AI Training Tasks</p>
        <p className={`mt-2 leading-6 text-slate-300 ${compact ? "text-[11px]" : "text-sm"}`}>
          {count} open training {count === 1 ? "brief" : "briefs"}. Complete these tasks to generate high-quality data for our models. Top performers will be prioritized for premium paid projects.
        </p>
      </div>
    );
  } catch {
    return unavailableMessage(compact);
  }
}
