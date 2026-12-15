import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { parseTaskMediaReport, redactTaskMediaUrl } from "@/lib/task-media-errors";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in to report a task media issue." }, { status: 401 });
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.includes("application/json")) return NextResponse.json({ error: "A JSON report is required." }, { status: 415 });
  // Bound before parsing: unknown input cannot supply a URL, worker id, task id or arbitrary log message.
  const raw = await request.text();
  if (raw.length > 2048) return NextResponse.json({ error: "The report is too large." }, { status: 413 });
  let report;
  try { report = parseTaskMediaReport(JSON.parse(raw)); } catch { report = null; }
  if (!report) return NextResponse.json({ error: "Invalid media report." }, { status: 400 });
  try {
    const db = adminDb();
    const { data: assignment, error: assignmentError } = await db.from("gamdir_task_assignments")
      .select("id,task_id").eq("id", report.assignmentId).eq("user_id", userId).limit(1).maybeSingle();
    if (assignmentError) return NextResponse.json({ error: "The report could not be verified." }, { status: 503 });
    if (!assignment) return NextResponse.json({ error: "That ticket does not belong to your account." }, { status: 404 });
    const { data: task, error: taskError } = await db.from("gamdir_tasks")
      .select("id,work_type,media_url").eq("id", assignment.task_id).limit(1).maybeSingle();
    if (taskError) return NextResponse.json({ error: "The report could not be verified." }, { status: 503 });
    if (!task || task.work_type !== report.mediaKind) return NextResponse.json({ error: "The media type does not match this ticket." }, { status: 400 });
    const { error } = await db.from("gamdir_task_media_errors").upsert({
      assignment_id: assignment.id,
      task_id: task.id,
      user_id: userId,
      media_kind: report.mediaKind,
      error_code: report.errorCode,
      attempts: report.attempts,
      media_url: redactTaskMediaUrl(task.media_url),
      last_reported_at: new Date().toISOString(),
    }, { onConflict: "assignment_id,media_kind,error_code" });
    if (error) return NextResponse.json({ error: "The media issue could not be logged. Contact the research team with your ticket code." }, { status: 503 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "The media issue could not be logged." }, { status: 503 });
  }
}

export async function GET(request: Request) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in to view media reports." }, { status: 401 });
  try {
    const db = adminDb();
    const { data: profile, error: profileError } = await db.from("gamdir_profiles").select("role").eq("id", userId).limit(1).maybeSingle();
    if (profileError || profile?.role !== "admin") return NextResponse.json({ error: "Administrator access is required." }, { status: 403 });
    const params = new URL(request.url).searchParams;
    const offset = Number(params.get("offset") ?? 0);
    if (!Number.isInteger(offset) || offset < 0 || offset > 100000) return NextResponse.json({ error: "Invalid report page." }, { status: 400 });
    const { data, error } = await db.from("gamdir_task_media_errors")
      .select("id,assignment_id,task_id,user_id,media_kind,error_code,attempts,media_url,created_at,last_reported_at")
      .order("last_reported_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 49).limit(50);
    if (error) return NextResponse.json({ error: "Media reports are unavailable." }, { status: 503 });
    return NextResponse.json({ reports: data, nextOffset: data?.length === 50 ? offset + 50 : null });
  } catch {
    return NextResponse.json({ error: "Media reports are unavailable." }, { status: 503 });
  }
}
