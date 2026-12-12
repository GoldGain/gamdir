import { NextResponse } from "next/server";
import { getInterviewById } from "@/lib/interview-data";
import { interviewInfrastructureReady, issueInterviewToken } from "@/lib/interview-livekit";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(_request: Request, { params }: { params: Promise<{ interviewId: string }> }) {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { interviewId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(interviewId)) return NextResponse.json({ error: "Interview not found." }, { status: 404 });
  if (!interviewInfrastructureReady()) return NextResponse.json({ error: "The voice service is not configured." }, { status: 503 });

  const interview = await getInterviewById(interviewId);
  if (!interview || interview.user_id !== userId || interview.status !== "in_progress") {
    return NextResponse.json({ error: "This interview is not available to your account." }, { status: 403 });
  }

  try {
    const credentials = await issueInterviewToken(interview.room_name, userId);
    const question = interview.questions[interview.current_index] ?? interview.questions[interview.questions.length - 1] ?? null;
    return NextResponse.json({
      ...credentials,
      question,
      index: interview.current_index,
      answers: interview.answers,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The interview room is temporarily unavailable." }, { status: 503 });
  }
}
