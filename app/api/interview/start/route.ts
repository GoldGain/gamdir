import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/db";
import { generateOpeningQuestion } from "@/lib/interview-ai";
import { createInterviewRoom, deleteInterviewRoom, interviewInfrastructureReady, issueInterviewToken } from "@/lib/interview-livekit";
import { INTERVIEW_MAX_ANSWER_SECONDS, INTERVIEW_QUESTION_COUNT } from "@/lib/interview-policy";
import { transcriptionConfigured } from "@/lib/interview-transcribe";
import { currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 60;

const errorCopy: Record<string, { status: number; message: string }> = {
  interview_account_ineligible: { status: 403, message: "An active, verified contributor account is required." },
  interview_not_required: { status: 409, message: "Your voice interview is already approved." },
  interview_already_open: { status: 409, message: "You already have an interview in progress or awaiting review." },
  interview_attempt_limit: { status: 429, message: "You have reached the interview limit for today. Please try again tomorrow." },
  interview_attempts_exhausted: { status: 403, message: "You have used all 10 interview attempts. The voice interview is now permanently locked for this account." },
  interview_question_invalid: { status: 502, message: "The interview question could not be prepared. Please retry." },
  interview_room_invalid: { status: 500, message: "The interview room could not be prepared. Please retry." },
};

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const known = Object.entries(errorCopy).find(([key]) => message.includes(key));
  if (known) return NextResponse.json({ error: known[1].message, code: known[0] }, { status: known[1].status, headers: { "Cache-Control": "no-store" } });
  console.error("interview_start_failed", message.slice(0, 300));
  return NextResponse.json({ error: "The interview could not be started. Please retry in a moment.", code: "interview_start_failed" }, { status: 503, headers: { "Cache-Control": "no-store" } });
}

export async function POST() {
  const userId = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Sign in to start the interview." }, { status: 401, headers: { "Cache-Control": "no-store" } });

  if (!interviewInfrastructureReady()) {
    return NextResponse.json({ error: "The voice interview service is not configured yet.", code: "interview_livekit_not_configured" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!transcriptionConfigured()) {
    return NextResponse.json({ error: "The interview transcription service is not configured yet.", code: "interview_transcription_not_configured" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const db = adminDb();
  const { data: profile, error: profileError } = await db.from("gamdir_profiles").select("role").eq("id", userId).maybeSingle();
  if (profileError || profile?.role !== "worker") {
    return NextResponse.json({ error: "An active contributor account is required." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  const roomName = `gamdir_interview_${randomUUID()}`;
  let interviewId: string | null = null;
  try {
    const opening = await generateOpeningQuestion();
    const { data, error } = await db.rpc("gamdir_interview_start", {
      p_user_id: userId,
      p_room_name: roomName,
      p_question: opening.question,
    });
    if (error) throw new Error(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.interview_id) throw new Error("interview_room_invalid");
    interviewId = String(row.interview_id);

    await createInterviewRoom(roomName);
    const credentials = await issueInterviewToken(roomName, userId);
    return NextResponse.json({
      interviewId,
      attemptNumber: Number(row.attempt_number) || 1,
      totalQuestions: INTERVIEW_QUESTION_COUNT,
      maxAnswerSeconds: INTERVIEW_MAX_ANSWER_SECONDS,
      question: { index: 0, text: opening.question },
      fallback: opening.fallback,
      ...credentials,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (interviewId) {
      await deleteInterviewRoom(roomName);
      await db.rpc("gamdir_interview_expire", { p_interview_id: interviewId, p_user_id: userId });
    }
    return failure(error);
  }
}
