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
    async getTask(id, ownerId) {
      const { data, error } = await adminDb().rpc("get_gamdir_worker_task_details", {
        p_user_id: ownerId,
        p_task_id: id,
      });
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
}
