import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
export const runtime = "nodejs";
export const maxDuration = 60;
const BUCKET = "gamdir-interview-recordings";
export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET?.trim();
  const authorization = request.headers.get("authorization");
  const cronSchedule = request.headers.get("x-vercel-cron-schedule");
  // Prefer CRON_SECRET when configured; the exact schedule header keeps the
  // existing production project operational until that variable is added.
  if ((expected && authorization !== `Bearer ${expected}`) || (!expected && cronSchedule !== "17 2 * * *")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = adminDb();
  const { data, error } = await db.from("gamdir_voice_interviews").select("id,answers,final_audio_path").in("status", ["approved", "rejected"]).not("audio_delete_after", "is", null).lte("audio_delete_after", new Date().toISOString()).is("audio_deleted_at", null).limit(100);
  if (error) return NextResponse.json({ error: "Cleanup query failed" }, { status: 503 });
  let deleted = 0;
  for (const row of data ?? []) {
    const paths = [...(Array.isArray(row.answers) ? row.answers : []).map((a: { audio_path?: unknown }) => typeof a.audio_path === "string" ? a.audio_path : ""), typeof row.final_audio_path === "string" ? row.final_audio_path : ""].filter(Boolean);
    if (paths.length) await db.storage.from(BUCKET).remove(paths);
    const answers = Array.isArray(row.answers) ? row.answers.map((a: Record<string, unknown>) => ({ ...a, audio_path: "" })) : [];
    const { error: updateError } = await db.from("gamdir_voice_interviews").update({ answers, final_audio_path: null, audio_deleted_at: new Date().toISOString() }).eq("id", row.id);
    if (!updateError) deleted += 1;
  }
  return NextResponse.json({ deleted, scanned: data?.length ?? 0 });
}
