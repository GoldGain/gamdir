import { getWorkerQualification } from "@/components/worker-qualification";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { taskDetailsResponse } from "./access";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ taskId: string }> }) {
  const { taskId } = await context.params;
  return taskDetailsResponse(taskId, {
    currentUserId,
    async getTier(userId) {
      const { data, error } = await adminDb().from("gamdir_profiles").select("tier_level").eq("id", userId).maybeSingle();
      if (error || !data || data.tier_level == null) return null;
      return Number(data.tier_level);
    },
    getQualification: getWorkerQualification,
    async getTask(id) {
      const { data, error } = await adminDb().from("gamdir_tasks")
        .select("instructions,pay_rate_usd,tier_requirement,is_sample,status")
        .eq("id", id).eq("status", "open").maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}
