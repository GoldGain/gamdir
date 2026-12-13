type TaskRow = {
  instructions: string | null;
  pay_rate_usd: number | string | null;
  tier_requirement: number;
  is_sample: boolean;
  status: string;
  marketplace_visible: boolean;
  task_kind: string;
  assignment_owned: boolean;
};

type TaskAccessDependencies = {
  currentUserId: () => Promise<string | null>;
  getTier: (userId: string) => Promise<number | null>;
  getQualification: (userId: string, tier: number) => Promise<{ qualified: boolean; unavailable: boolean }>;
  getTask: (taskId: string, userId: string) => Promise<TaskRow | null>;
};

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "Vary": "Cookie",
  "X-Content-Type-Options": "nosniff",
};

function reply(body: object, status: number) {
  return Response.json(body, { status, headers });
}

/** No detail may be returned before the current account, qualification and tier checks. */
export async function taskDetailsResponse(taskId: string, dependencies: TaskAccessDependencies): Promise<Response> {
  try {
    const userId = await dependencies.currentUserId();
    if (!userId) return reply({ code: "AUTH_REQUIRED" }, 401);
    if (!taskId || taskId.length > 128 || /[\u0000-\u001f\u007f]/.test(taskId)) return reply({ code: "NOT_FOUND" }, 404);

    const tier = await dependencies.getTier(userId);
    if (tier === null || !Number.isSafeInteger(tier) || tier < 0) return reply({ code: "UNAVAILABLE" }, 503);
    const qualification = await dependencies.getQualification(userId, tier);
    if (qualification.unavailable) return reply({ code: "UNAVAILABLE" }, 503);
    if (!qualification.qualified || tier < 1) return reply({ code: "QUALIFICATION_REQUIRED" }, 403);

    const task = await dependencies.getTask(taskId, userId);
    if (!task || task.task_kind === "voice_conversation") return reply({ code: "NOT_FOUND" }, 404);
    if (task.task_kind !== "standard" || typeof task.marketplace_visible !== "boolean" || typeof task.assignment_owned !== "boolean") return reply({ code: "UNAVAILABLE" }, 503);
    const isPublicAndOpen = task.status === "open" && task.marketplace_visible;
    if (!isPublicAndOpen && !task.assignment_owned) return reply({ code: "NOT_FOUND" }, 404);
    if (typeof task.is_sample !== "boolean") return reply({ code: "UNAVAILABLE" }, 503);
    // Compatibility rows may retain legacy tiers; active paid listings still enforce their live tier.
    if (!task.is_sample) {
      if (!Number.isSafeInteger(task.tier_requirement) || task.tier_requirement < 0) return reply({ code: "UNAVAILABLE" }, 503);
      if (tier < task.tier_requirement) return reply({ code: "TIER_REQUIRED" }, 403);
    }
    const rate = task.pay_rate_usd === null ? null : Number(task.pay_rate_usd);
    return reply({
      instructions: task.instructions ?? "",
      isSample: task.is_sample,
      pay: !task.is_sample && rate !== null && Number.isFinite(rate) ? `$${rate.toFixed(2)}` : null,
    }, 200);
  } catch {
    return reply({ code: "UNAVAILABLE" }, 503);
  }
}
