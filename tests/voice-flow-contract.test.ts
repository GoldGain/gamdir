import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(new URL("../supabase/migrations/202612020001_voice_conversation_training.sql", import.meta.url), "utf8");
const webhook = readFileSync(new URL("../app/api/voice/webhook/route.ts", import.meta.url), "utf8");
const recording = readFileSync(new URL("../app/api/voice/sessions/[sessionId]/recording/route.ts", import.meta.url), "utf8");
const worker = readFileSync(new URL("../supabase/functions/voice-cleaner/index.ts", import.meta.url), "utf8");
const actions = readFileSync(new URL("../app/dashboard/voice-actions.ts", import.meta.url), "utf8");
const hardening = readFileSync(new URL("../supabase/migrations/202612020003_voice_lifecycle_hardening.sql", import.meta.url), "utf8");
const invocationAuth = readFileSync(new URL("../supabase/migrations/20261202131500_voice_cleanup_invocation_auth.sql", import.meta.url), "utf8");
const startRoute = readFileSync(new URL("../app/api/voice/sessions/[sessionId]/start/route.ts", import.meta.url), "utf8");
const livekit = readFileSync(new URL("../lib/voice-livekit.ts", import.meta.url), "utf8");

test("database qualification requires active verified Tier 1 worker and strict current assessment RPC", () => {
  assert.match(migration, /account\.status\s*=\s*'active'/);
  assert.match(migration, /account\.email_verified_at\s+IS NOT NULL/);
  assert.match(migration, /profile\.role\s*=\s*'worker'/);
  assert.match(migration, /coalesce\(profile\.tier_level,\s*0\)\s*>=\s*1/);
  assert.match(migration, /gamdir_qualification_is_complete\(account\.id\)/);
  assert.match(actions, /getWorkerQualification\(userId/);
});

test("invite creation and acceptance reject self-invites and replayed or expired invitations", () => {
  assert.match(migration, /p_host_user_id\s*=\s*p_guest_user_id/);
  assert.match(migration, /v_session\.status\s*<>\s*'invited'/);
  assert.match(migration, /v_session\.invite_expires_at\s*<=\s*clock_timestamp\(\)/);
  assert.match(migration, /voice_invite_replayed_or_expired/);
});

test("recording cannot begin without two explicit consents", () => {
  assert.match(migration, /v_session\.host_consented_at\s+IS NULL\s+OR\s+v_session\.guest_consented_at\s+IS NULL/);
  assert.match(migration, /host_consented_at=coalesce\(host_consented_at,clock_timestamp\(\)\)/);
  assert.match(migration, /guest_consented_at=coalesce\(guest_consented_at,clock_timestamp\(\)\)/);
});

test("session end is server-deadline-only and the browser never controls payment", () => {
  assert.match(migration, /clock_timestamp\(\)<v\.deadline_at/);
  assert.match(migration, /deadline_at\s+IS NOT NULL\s+AND\s+v_now>=deadline_at/);
  assert.match(migration, /host_connected_seconds[\s\S]*>=600[\s\S]*guest_connected_seconds[\s\S]*>=600/);
  assert.match(migration, /deadline_at=coalesce\(deadline_at,v_now\+interval '10 minutes'\)/);
});

test("webhook uses raw-body signature verification and database event ID dedupe", () => {
  assert.match(webhook, /await request\.text\(\)/);
  assert.match(webhook, /receive\(raw, authorization\)/);
  assert.match(migration, /event_id\s+text PRIMARY KEY/);
  assert.match(migration, /ON CONFLICT\(event_id\) DO NOTHING/);
  assert.match(migration, /IF NOT FOUND THEN RETURN false/);
});

test("private playback is limited to session participants/admins and short-lived signed URLs", () => {
  assert.match(recording, /host_user_id\s*===\s*userId\s*\|\|\s*session\.data\.guest_user_id\s*===\s*userId\s*\|\|\s*profile\.data\?\.role\s*===\s*"admin"/);
  assert.match(recording, /recording_deleted_at/);
  assert.match(recording, /createSignedUrl\(session\.data\.recording_path,\s*60\)/);
});

test("atomic review locks a pending session and only credits two unique pending ledger entries", () => {
  assert.match(migration, /UNIQUE \(session_id, user_id\)/);
  assert.match(migration, /WHERE id=p_session_id FOR UPDATE/);
  assert.match(migration, /count\(\*\) FROM public\.gamdir_voice_credits WHERE session_id=p_session_id AND status='pending'/);
  assert.match(migration, /UPDATE public\.gamdir_voice_credits SET status='credited',credited_at=v_now WHERE session_id=p_session_id AND status='pending' RETURNING user_id,amount_usd/);
  assert.match(migration, /IF v_count<>2 THEN RAISE EXCEPTION 'voice_credit_ledger_incomplete'/);
});

test("cleanup calls Storage API, records retry failures, and blocks new sessions on stale or overdue cleanup", () => {
  assert.match(worker, /\.storage\.from\(recording\.recording_bucket\)\.remove\(\[recording\.recording_path\]\)/);
  assert.match(worker, /gamdir_voice_record_cleanup_failure/);
  assert.match(migration, /last_success_at >= clock_timestamp\(\) - interval '3 minutes'/);
  assert.match(migration, /AND NOT EXISTS \([\s\S]*recording_deleted_at IS NULL[\s\S]*recording_delete_after <= clock_timestamp\(\)/);
  assert.match(migration, /voice_cleanup_unhealthy/);
});

test("participant connection duration is reconstructed from event time, not webhook arrival order", () => {
  assert.match(hardening, /CREATE TABLE IF NOT EXISTS public\.gamdir_voice_participant_events/);
  assert.match(hardening, /ORDER BY occurred_at,CASE WHEN event_type='participant_joined' THEN 0 ELSE 1 END,event_id/);
  assert.match(hardening, /gamdir_voice_recalculate_presence/);
  assert.match(hardening, /host_connected_seconds=coalesce\(v_seconds,0\)/);
  assert.match(hardening, /deadline_at=least\(coalesce\(deadline_at,v_overlap\+interval '10 minutes'\),v_overlap\+interval '10 minutes'\)/);
});

test("pending credits are created only by the Egress-terminal finalizer after a settlement grace", () => {
  const applyStart = hardening.indexOf("CREATE OR REPLACE FUNCTION public.gamdir_voice_apply_webhook");
  const finalizeStart = hardening.indexOf("CREATE OR REPLACE FUNCTION public.gamdir_voice_finalize_ending");
  assert.ok(applyStart >= 0 && finalizeStart > applyStart);
  assert.doesNotMatch(hardening.slice(applyStart, finalizeStart), /INSERT INTO public\.gamdir_voice_credits/);
  assert.match(hardening, /v\.egress_status NOT IN \('complete','failed'\)/);
  assert.match(hardening, /v\.egress_ended_at>clock_timestamp\(\)-interval '5 minutes'/);
  assert.match(hardening, /INSERT INTO public\.gamdir_voice_credits\(session_id,user_id,amount_usd,status\)/);
});

test("cleanup never deletes a recording while Egress is active and unresolved operational alerts block new sessions", () => {
  assert.match(worker, /\.in\("egress_status", \["complete", "failed"\]\)/);
  assert.match(worker, /gamdir_voice_finalize_ending/);
  assert.match(worker, /rpc\("gamdir_voice_alert_egress_stalled"/);
  assert.match(worker, /update\(\{ updated_at: now \}\)/);
  assert.match(hardening, /CREATE OR REPLACE FUNCTION public\.gamdir_voice_alert_egress_stalled/);
  assert.match(hardening, /v_egress_status IN \('complete','failed'\) AND v_egress_ended_at IS NOT NULL/);
  assert.match(worker, /\.eq\("status", "ending"\)\.order\("updated_at", \{ ascending: true \}\)\.order\("id"/);
  assert.match(worker, /\.\.\.\(ending\.data \?\? \[\]\)/);
  assert.match(worker, /gamdir_voice_expire_invite/);
  assert.match(worker, /if \(resolveError\) throw resolveError/);
  assert.match(worker, /if \(recordError\) throw recordError/);
  assert.match(hardening, /alert\.alert_type IN \('recording_delete_failed','room_end_failed','egress_stalled'\)/);
});

test("cleanup invocation uses a Vault-generated token, a stored digest, and restricted validation", () => {
  assert.match(invocationAuth, /gen_random_bytes\(48\)/);
  assert.match(invocationAuth, /vault\.create_secret/);
  assert.match(invocationAuth, /token_digest = extensions\.digest/);
  assert.match(invocationAuth, /GRANT EXECUTE ON FUNCTION public\.gamdir_voice_cleanup_authorize\(text\) TO service_role/);
  assert.match(worker, /x-voice-cleanup-secret/);
  assert.match(worker, /gamdir_voice_cleanup_authorize/);
  assert.doesNotMatch(worker, /VOICE_CLEANUP_INVOCATION_SECRET/);
});

test("a mid-start failure stops known Egress and records its state before reporting failure", () => {
  assert.match(startRoute, /stopLivekitEgress\(egressId\)/);
  assert.match(startRoute, /gamdir_voice_abort_started_egress/);
  assert.match(livekit, /\.egress\.stopEgress\(egressId\)/);
  assert.match(hardening, /CREATE OR REPLACE FUNCTION public\.gamdir_voice_abort_started_egress/);
  assert.match(hardening, /AND egress_ended_at IS NULL/);
  const cancelStart = migration.slice(migration.indexOf("CREATE OR REPLACE FUNCTION public.gamdir_voice_cancel_start"), migration.indexOf("REVOKE ALL ON FUNCTION public.gamdir_voice_cancel_start"));
  assert.match(cancelStart, /status='ending'/);
  assert.match(cancelStart, /alert_type,session_id,detail\)[\s\S]*'egress_stalled'/);
  assert.doesNotMatch(cancelStart, /egress_status='failed'/);
  assert.doesNotMatch(cancelStart, /recording_delete_after=/);
  assert.match(cancelStart, /status='starting' FOR UPDATE/);
  assert.match(cancelStart, /v_egress_status NOT IN \('complete','failed'\) OR v_egress_ended_at IS NULL/);
});
