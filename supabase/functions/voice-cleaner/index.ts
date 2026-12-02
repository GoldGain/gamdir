import { createClient } from "npm:@supabase/supabase-js@2";
import { LiveKitAPI } from "npm:livekit-server-sdk@2.20.1";

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const livekitHost = Deno.env.get("LIVEKIT_URL") ?? "";
  const livekitKey = Deno.env.get("LIVEKIT_API_KEY") ?? "";
  const livekitSecret = Deno.env.get("LIVEKIT_API_SECRET") ?? "";
  if (!url || !serviceKey) return new Response("Cleaner service credentials are missing", { status: 503 });

  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  const invocationSecret = request.headers.get("x-voice-cleanup-secret") ?? "";
  if (!/^[0-9a-f]{96}$/.test(invocationSecret)) return new Response("Unauthorized", { status: 401 });
  const { data: authorized, error: authorizationError } = await db.rpc("gamdir_voice_cleanup_authorize", { p_candidate: invocationSecret });
  if (authorizationError) {
    console.error("Voice cleaner authorization check failed", authorizationError.message);
    return new Response("Cleaner authorization unavailable", { status: 503 });
  }
  if (authorized !== true) return new Response("Unauthorized", { status: 401 });

  const failures: string[] = [];
  try {
    const nowDate = new Date();
    const now = nowDate.toISOString();
    const fiveMinutesAgo = new Date(nowDate.getTime() - 300_000).toISOString();
    const tenMinutesAgo = new Date(nowDate.getTime() - 600_000).toISOString();
    const [starting, deadlineActive, noShowActive, ending, expiredInvites] = await Promise.all([
      db.from("gamdir_voice_sessions").select("id,room_name,status,egress_status,egress_ended_at,ended_at").eq("status", "starting").lte("join_by_at", now).order("join_by_at", { ascending: true }).limit(100),
      db.from("gamdir_voice_sessions").select("id,room_name,status,egress_status,egress_ended_at,ended_at").eq("status", "active").not("deadline_at", "is", null).lte("deadline_at", now).order("deadline_at", { ascending: true }).limit(100),
      db.from("gamdir_voice_sessions").select("id,room_name,status,egress_status,egress_ended_at,ended_at").eq("status", "active").is("started_at", null).lte("join_by_at", now).order("join_by_at", { ascending: true }).limit(100),
      db.from("gamdir_voice_sessions").select("id,room_name,status,egress_status,egress_ended_at,ended_at").eq("status", "ending").order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(100),
      db.from("gamdir_voice_sessions").select("id").in("status", ["invited", "accepted", "consenting"]).lte("invite_expires_at", now).order("invite_expires_at", { ascending: true }).limit(100),
    ]);
    if (starting.error) throw starting.error;
    if (deadlineActive.error) throw deadlineActive.error;
    if (noShowActive.error) throw noShowActive.error;
    if (ending.error) throw ending.error;
    if (expiredInvites.error) throw expiredInvites.error;

    const dueById = new Map<string, NonNullable<typeof starting.data>[number]>();
    for (const session of [...(starting.data ?? []), ...(deadlineActive.data ?? []), ...(noShowActive.data ?? []), ...(ending.data ?? [])]) dueById.set(session.id, session);
    const dueRooms = [...dueById.values()];
    if (dueRooms.length && (!livekitHost || !livekitKey || !livekitSecret)) throw new Error("LiveKit cleanup credentials missing");
    const livekit = dueRooms.length ? new LiveKitAPI({ host: livekitHost, apiKey: livekitKey, secret: livekitSecret }) : null;

    for (const session of dueRooms) {
      try {
        const rooms = await livekit!.room.listRooms([session.room_name]);
        if (rooms.some((room) => room.name === session.room_name)) await livekit!.room.deleteRoom(session.room_name);
        const { error: updateError } = await db.from("gamdir_voice_sessions")
          .update({ status: "ending", ended_at: now, updated_at: now })
          .eq("id", session.id).in("status", ["starting", "active"]);
        if (updateError) throw updateError;
        if (session.status === "ending" && !session.ended_at) {
          const { error: endedAtError } = await db.from("gamdir_voice_sessions")
            .update({ ended_at: now, updated_at: now }).eq("id", session.id).eq("status", "ending").is("ended_at", null);
          if (endedAtError) throw endedAtError;
        }
        if (session.status === "starting" && !["complete", "failed"].includes(session.egress_status)) {
          const detail = "A Voice session did not finish startup before its join deadline. The room was closed, but Egress must be verified as terminal before cleanup resumes.";
          const { data: alertRecorded, error: alertError } = await db.rpc("gamdir_voice_alert_egress_stalled", { p_session_id: session.id, p_detail: detail });
          if (alertError) throw alertError;
          if (alertRecorded) failures.push(`egress_start_stalled:${session.id}`);
        }
        const { error: resolveError } = await db.from("gamdir_voice_cleanup_alerts")
          .update({ resolved_at: now }).eq("alert_type", "room_end_failed").eq("session_id", session.id).is("resolved_at", null);
        if (resolveError) throw resolveError;
      } catch (error) {
        const detail = messageOf(error, "room closure failed");
        failures.push(`room:${session.id}:${detail}`);
        const { data: existing, error: lookupError } = await db.from("gamdir_voice_cleanup_alerts")
          .select("id").eq("alert_type", "room_end_failed").eq("session_id", session.id).is("resolved_at", null).limit(1);
        if (lookupError) throw lookupError;
        if (!existing?.length) {
          const { error: alertError } = await db.from("gamdir_voice_cleanup_alerts")
            .insert({ alert_type: "room_end_failed", session_id: session.id, detail: detail.slice(0, 1000) });
          if (alertError) throw alertError;
        }
      } finally {
        if (session.status === "ending") {
          const { error: rotateError } = await db.from("gamdir_voice_sessions")
            .update({ updated_at: now }).eq("id", session.id).eq("status", "ending");
          if (rotateError) throw rotateError;
        }
      }
    }

    let finalized = 0;
    for (const session of ending.data ?? []) {
      const terminalEgress = session.egress_status === "complete" || session.egress_status === "failed";
      if (terminalEgress && session.egress_ended_at && Date.parse(session.egress_ended_at) <= Date.parse(fiveMinutesAgo)) {
        const { data, error } = await db.rpc("gamdir_voice_finalize_ending", { p_session_id: session.id });
        if (error) {
          failures.push(`finalize:${session.id}:${error.message}`);
          continue;
        }
        if (data === true) finalized++;
        continue;
      }

      if (!terminalEgress && session.ended_at && Date.parse(session.ended_at) <= Date.parse(tenMinutesAgo)) {
        const detail = "LiveKit Egress has not reached a terminal state ten minutes after room end. The recording is retained; new voice sessions stay blocked until this is resolved.";
        const { data: alertRecorded, error: alertError } = await db.rpc("gamdir_voice_alert_egress_stalled", { p_session_id: session.id, p_detail: detail });
        if (alertError) throw alertError;
        if (alertRecorded) failures.push(`egress_stalled:${session.id}`);
      }
    }

    for (const session of expiredInvites.data ?? []) {
      const { error } = await db.rpc("gamdir_voice_expire_invite", { p_session_id: session.id });
      if (error) failures.push(`expire:${session.id}:${error.message}`);
    }

    const { data: dueFiles, error: dueError } = await db.from("gamdir_voice_sessions")
      .select("id,recording_bucket,recording_path")
      .not("recording_path", "is", null).is("recording_deleted_at", null)
      .in("egress_status", ["complete", "failed"]).not("recording_delete_after", "is", null)
      .lte("recording_delete_after", now).or(`cleanup_next_attempt_at.is.null,cleanup_next_attempt_at.lte.${now}`)
      .order("recording_delete_after", { ascending: true }).limit(100);
    if (dueError) throw dueError;

    for (const recording of dueFiles ?? []) {
      try {
        const { error } = await db.storage.from(recording.recording_bucket).remove([recording.recording_path]);
        if (error) throw error;
        const { error: markError } = await db.rpc("gamdir_voice_mark_recording_deleted", { p_session_id: recording.id });
        if (markError) throw markError;
      } catch (error) {
        const detail = messageOf(error, "recording deletion failed");
        failures.push(`recording:${recording.id}:${detail}`);
        const { error: recordError } = await db.rpc("gamdir_voice_record_cleanup_failure", { p_session_id: recording.id, p_error: detail });
        if (recordError) throw recordError;
      }
    }

    const success = failures.length === 0;
    const summary = failures.slice(0, 5).join("; ").slice(0, 1000) || null;
    const { error: heartbeatError } = await db.rpc("gamdir_voice_record_worker_heartbeat", { p_success: success, p_error: summary });
    if (heartbeatError) throw heartbeatError;
    if (!success) console.error("Voice cleaner completed with unresolved operations", summary);
    return Response.json({ ok: success, endedRooms: dueRooms.length, finalized, expiredInvites: expiredInvites.data?.length ?? 0, processedRecordings: dueFiles?.length ?? 0, failures: failures.length }, { status: success ? 200 : 503 });
  } catch (error) {
    const detail = messageOf(error, "cleanup worker failure");
    console.error("Voice cleaner failed", detail);
    const { error: heartbeatError } = await db.rpc("gamdir_voice_record_worker_heartbeat", { p_success: false, p_error: detail.slice(0, 1000) });
    if (heartbeatError) console.error("Voice cleaner could not persist failed heartbeat", heartbeatError.message);
    return Response.json({ ok: false, error: "Cleanup worker failed." }, { status: 503 });
  }
});
