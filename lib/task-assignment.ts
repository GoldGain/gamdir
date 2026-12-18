export type AssignmentStatus = "assigned" | "in_progress" | "submitted" | "completed" | "cancelled";

export const ASSIGNMENT_STATUS_LABELS: Record<AssignmentStatus, string> = {
  assigned: "Assigned",
  in_progress: "In progress",
  submitted: "Submitted",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function assignmentStatusLabel(status: string) {
  return ASSIGNMENT_STATUS_LABELS[status as AssignmentStatus] ?? "Assigned";
}

export function assignmentStatusTone(status: string): "good" | "warn" | "neutral" {
  if (status === "completed") return "good";
  if (status === "submitted") return "warn";
  if (status === "cancelled") return "neutral";
  return "good";
}

export type AssignmentEligibilityInput = {
  taskStatus: string | null;
  workerStatus: string | null;
  workerRole: string | null;
  workerQualified: boolean;
};

/** Mirrors the server-side RPC checks so the dialog can explain a block early. */
export function assignmentEligibility(input: AssignmentEligibilityInput): { ok: boolean; reason: string | null } {
  if (!input.taskStatus) return { ok: false, reason: "This task no longer exists." };
  if (input.taskStatus !== "open") return { ok: false, reason: "Only open tasks can be assigned. Restore the task first." };
  if (!input.workerStatus) return { ok: false, reason: "That worker account could not be found." };
  if (input.workerStatus !== "active") return { ok: false, reason: "That account is banned and cannot receive tasks." };
  if (input.workerRole === "admin") return { ok: false, reason: "Administrator accounts cannot be assigned worker tasks." };
  if (!input.workerQualified) return { ok: false, reason: "That worker has not completed voice interview and document approval." };
  return { ok: true, reason: null };
}

/** UI guidance only: the database tier trigger remains authoritative. */
export function assignmentTierEligibility(workerTier: unknown, taskTier: unknown, isSample: boolean): { ok: boolean; reason: string | null } {
  if (isSample) return { ok: true, reason: null };
  if (typeof workerTier !== "number" || !Number.isInteger(workerTier) || workerTier < 0 || workerTier > 5) {
    return { ok: false, reason: "The worker’s tier could not be verified. Refresh before assigning paid work." };
  }
  if (typeof taskTier !== "number" || !Number.isInteger(taskTier) || taskTier < 1 || taskTier > 3) {
    return { ok: false, reason: "The task’s tier requirement could not be verified. Refresh before assigning paid work." };
  }
  if (workerTier < taskTier) {
    return { ok: false, reason: `This task requires Tier ${taskTier}; this worker is Tier ${workerTier}. Choose an eligible worker or review a promotion in User Management.` };
  }
  return { ok: true, reason: null };
}

/** Converts an HTML date input (YYYY-MM-DD) into an end-of-day ISO timestamp. */
export function dueDateToIso(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = Date.parse(`${trimmed}T23:59:59.000Z`);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function formatDueDate(value: string | null | undefined) {
  if (!value) return "No due date";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "No due date";
  return new Date(parsed).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function assignmentErrorMessage(message: string | undefined) {
  const value = message ?? "";
  if (value.includes("task_not_open")) return "That task is not open. Restore it before assigning.";
  if (value.includes("task_tier_required")) return "This worker does not meet the task’s tier requirement. Choose an eligible worker or review a promotion in User Management.";
  if (value.includes("worker_not_qualified")) return "That worker has not completed voice interview and document approval.";
  if (value.includes("worker_inactive")) return "That account is banned and cannot receive tasks.";
  if (value.includes("worker_must_be_contributor")) return "Administrator accounts cannot be assigned worker tasks.";
  if (value.includes("worker_not_found")) return "That worker account could not be found.";
  if (value.includes("task_not_found")) return "That task no longer exists.";
  if (value.includes("admin_required")) return "Your administrator session is no longer valid.";
  return "The task could not be assigned. Refresh and try again.";
}

export function deliveryCopy(delivery: string | null | undefined) {
  if (delivery === "sent") return "Notification email sent to the worker.";
  if (delivery === "skipped") return "Record saved. Email was not sent because Resend is not configured.";
  if (delivery === "failed") return "Record saved, but the notification email could not be delivered.";
  return null;
}
