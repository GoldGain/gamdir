export const VOICE_DURATION_SECONDS = 600;
export const VOICE_REWARD_USD = 0.25;
export const VOICE_CLEANUP_HEARTBEAT_MS = 3 * 60 * 1000;

export function canInvite(hostId: string, guestId: string, hostQualified: boolean, guestQualified: boolean) {
  return Boolean(hostId && guestId && hostId !== guestId && hostQualified && guestQualified);
}

export function dualConsentSatisfied(hostConsentedAt: string | null, guestConsentedAt: string | null) {
  return Boolean(hostConsentedAt && guestConsentedAt);
}

export function mayEndSession(status: string, deadlineMs: number | null, nowMs = Date.now()) {
  return status === "active" && deadlineMs !== null && nowMs >= deadlineMs;
}

export function cleanupIsHealthy(lastSuccessMs: number | null, consecutiveFailures: number, lastError: string | null, overdueRecordings: number, nowMs = Date.now()) {
  return lastSuccessMs !== null && nowMs - lastSuccessMs <= VOICE_CLEANUP_HEARTBEAT_MS && consecutiveFailures === 0 && !lastError && overdueRecordings === 0;
}

export function cleanupRetryDelayMs(attempt: number) {
  return Math.min(3_600_000, 60_000 * (2 ** Math.min(Math.max(0, attempt - 1), 5)));
}

export function shouldCredit(decision: string, recordingExpired: boolean, pendingCredits: number) {
  return decision === "approved" && !recordingExpired && pendingCredits === 2;
}

export function canApplyCredit(ledgerStatus: string, decision: string) {
  return ledgerStatus === "pending" && decision === "approved";
}
