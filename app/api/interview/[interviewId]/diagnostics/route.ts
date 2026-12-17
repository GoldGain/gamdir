import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { getInterviewById } from "@/lib/interview-data";
import { isMicDiagnosticEvent, sanitizeDiagnostics } from "@/lib/interview-mic";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 15;

const noStore = { "Cache-Control": "no-store" };
const MAX_BODY_BYTES = 12_000;

/**
 * Fire-and-forget microphone diagnostics from the interview page.
 *
 * They contain only device / AudioContext metadata (never audio), are written
 * to a service-role-only table, and always answer 204 so a diagnostic problem
 * can never interrupt an interview.
 */
export async function POST(request: Request, { params }: { params: Promise<{ interviewId: string }> }) {
  try {
    const userId = await currentUserId();
    if (!userId) return new NextResponse(null, { status: 204, headers: noStore });
    const { interviewId } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(interviewId)) return new NextResponse(null, { status: 204, headers: noStore });

    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return new NextResponse(null, { status: 204, headers: noStore });
    let body: { event?: unknown; details?: unknown };
    try {
      body = JSON.parse(text);
    } catch {
      return new NextResponse(null, { status: 204, headers: noStore });
    }
    if (!isMicDiagnosticEvent(body.event)) return new NextResponse(null, { status: 204, headers: noStore });

    const interview = await getInterviewById(interviewId);
    if (!interview || interview.user_id !== userId || !["in_progress", "pending_review", "approved", "rejected"].includes(interview.status)) {
      return new NextResponse(null, { status: 204, headers: noStore });
    }

    const { error } = await adminDb().from("gamdir_interview_mic_diagnostics").insert({
      interview_id: interviewId,
      user_id: userId,
      event: body.event,
      details: sanitizeDiagnostics(body.details),
    });
    if (error) console.error("interview_mic_diagnostic_failed", error.message.slice(0, 200));
  } catch (error) {
    console.error("interview_mic_diagnostic_failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
  }
  return new NextResponse(null, { status: 204, headers: noStore });
}
