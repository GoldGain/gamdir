import { adminDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 30;

const BUCKET = "gamdir-interview-recordings";

function contentType(path: string) {
  if (path.endsWith(".ogg")) return "audio/ogg";
  if (path.endsWith(".wav")) return "audio/wav";
  if (path.endsWith(".mp4")) return "audio/mp4";
  if (path.endsWith(".mpeg")) return "audio/mpeg";
  if (path.endsWith(".m4a")) return "audio/x-m4a";
  return "audio/webm";
}

export async function GET(request: Request, { params }: { params: Promise<{ interviewId: string; index: string }> }) {
  const userId = await currentUserId();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const db = adminDb();
  const { data: profile, error: profileError } = await db.from("gamdir_profiles").select("role").eq("id", userId).maybeSingle();
  if (profileError || profile?.role !== "admin") return new Response("Forbidden", { status: 403 });

  const { interviewId, index: indexParam } = await params;
  const index = Number(indexParam);
  if (!/^[0-9a-f-]{36}$/i.test(interviewId) || !Number.isInteger(index) || index < 0 || index > 4) {
    return new Response("Not found", { status: 404 });
  }

  const { data: interview, error } = await db.from("gamdir_voice_interviews").select("user_id,answers").eq("id", interviewId).maybeSingle();
  if (error || !interview) return new Response("Not found", { status: 404 });

  const answers = Array.isArray(interview.answers) ? interview.answers as { index?: unknown; audio_path?: unknown }[] : [];
  const answer = answers.find((item) => Number(item.index) === index);
  const path = typeof answer?.audio_path === "string" ? answer.audio_path : "";
  // The object must live under this interview owner's prefix; never allow arbitrary bucket paths.
  if (!path || typeof interview.user_id !== "string" || !path.startsWith(`${interview.user_id}/${interviewId}/`)) return new Response("Not found", { status: 404 });

  const { data: file, error: downloadError } = await db.storage.from(BUCKET).download(path);
  if (downloadError || !file) return new Response("Recording unavailable", { status: 404 });

  const buffer = Buffer.from(await file.arrayBuffer());
  const type = contentType(path);
  const headers = new Headers({
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store, max-age=0",
    "Content-Disposition": `inline; filename="interview-${index + 1}.${path.split(".").pop() ?? "webm"}"`,
    "X-Content-Type-Options": "nosniff",
  });

  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), buffer.length - 1) : buffer.length - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < buffer.length) {
        const chunk = buffer.subarray(start, end + 1);
        headers.set("Content-Range", `bytes ${start}-${end}/${buffer.length}`);
        headers.set("Content-Length", String(chunk.length));
        return new Response(new Uint8Array(chunk), { status: 206, headers });
      }
      headers.set("Content-Range", `bytes */${buffer.length}`);
      return new Response(null, { status: 416, headers });
    }
  }

  headers.set("Content-Length", String(buffer.length));
  return new Response(new Uint8Array(buffer), { status: 200, headers });
}
