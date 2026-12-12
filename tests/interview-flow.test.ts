import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  INTERVIEW_MAX_ANSWER_SECONDS,
  INTERVIEW_MAX_AUDIO_BYTES,
  INTERVIEW_PASS_SCORE,
  INTERVIEW_QUESTION_COUNT,
  FINAL_COMPLETION_MESSAGE,
  FINAL_QUESTION_PROMPT,
  answerWindowMs,
  canSubmitAnswer,
  clampAnswerDuration,
  interviewIsStale,
  interviewApproved,
  minimumAnswerMs,
  normalizeAudioType,
  overallInterviewScore,
  recommendationFor,
  sanitizeTranscript,
  scoreBand,
  statusCopy,
  writtenAssessmentApproved,
} from "@/lib/interview-policy";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = source("supabase/migrations/202612120001_ai_voice_interview.sql");
const finaleMigration = source("supabase/migrations/202612120005_interview_finale_audio_retention.sql");

test("voice interview policy fixes five questions, a 45-second answer window and a 40/100 pass bar", () => {
  assert.equal(INTERVIEW_QUESTION_COUNT, 5);
  assert.equal(INTERVIEW_MAX_ANSWER_SECONDS, 45);
  assert.equal(answerWindowMs(), 45_000);
  assert.equal(minimumAnswerMs(), 8_000);
  assert.equal(INTERVIEW_PASS_SCORE, 40);
  assert.equal(INTERVIEW_MAX_AUDIO_BYTES, 15 * 1024 * 1024);
  assert.equal(canSubmitAnswer(4_000, true), false);
  assert.equal(canSubmitAnswer(10_000, false), false);
  assert.equal(canSubmitAnswer(10_000, true), true);
  assert.equal(clampAnswerDuration(Number.NaN), 0);
  assert.equal(clampAnswerDuration(999_999), 50_000);
});

test("AI scores aggregate, recommend approval and map to readable bands", () => {
  assert.equal(overallInterviewScore([]), 0);
  assert.equal(overallInterviewScore([80, 75, 90, 65, 100]), 82);
  assert.equal(overallInterviewScore([70, Number.NaN]), 35);
  assert.equal(recommendationFor(39.9), "reject");
  assert.equal(recommendationFor(40), "approve");
  assert.equal(scoreBand(null).label, "Awaiting score");
  assert.equal(scoreBand(88).label, "Excellent");
  assert.equal(scoreBand(42).label, "Meets the bar");
  assert.equal(scoreBand(55).label, "Meets the bar");
  assert.equal(scoreBand(20).label, "Below the bar");
  assert.equal(interviewApproved("approved"), true);
  assert.equal(interviewApproved("pending_review"), false);
  assert.equal(interviewApproved(null), false);
});

test("written assessment approval mirrors the 8/10 auto-pass contract", () => {
  assert.equal(writtenAssessmentApproved({ score: 8, passed: true, reviewStatus: "approved" }), true);
  assert.equal(writtenAssessmentApproved({ score: 7, passed: true, reviewStatus: "approved" }), false);
  assert.equal(writtenAssessmentApproved({ score: 9, passed: true, reviewStatus: "pending" }), false);
  assert.equal(writtenAssessmentApproved(null), false);
});

test("transcripts and audio types are sanitized before storage", () => {
  assert.equal(sanitizeTranscript("  Hello\u0000   world \n next  "), "Hello world next");
  assert.equal(sanitizeTranscript("x".repeat(5_000)).length, 4_000);
  assert.deepEqual(normalizeAudioType("audio/webm;codecs=opus"), { mime: "audio/webm", extension: "webm" });
  assert.deepEqual(normalizeAudioType("audio/ogg"), { mime: "audio/ogg", extension: "ogg" });
  assert.deepEqual(normalizeAudioType("application/octet-stream"), { mime: "audio/webm", extension: "webm" });
});

test("abandoned interview tabs expire after two hours and status copy explains the gate", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  assert.equal(interviewIsStale({ status: "in_progress", last_activity_at: "2026-12-12T10:30:00Z", started_at: "2026-12-12T10:00:00Z" }, now), false);
  assert.equal(interviewIsStale({ status: "in_progress", last_activity_at: "2026-12-12T09:30:00Z", started_at: "2026-12-12T09:00:00Z" }, now), true);
  assert.equal(interviewIsStale({ status: "pending_review", last_activity_at: "2026-01-01T00:00:00Z", started_at: "2026-01-01T00:00:00Z" }, now), false);
  assert.match(statusCopy("pending_review").detail, /document upload/);
  assert.match(statusCopy("approved").detail, /document upload/i);
  assert.match(statusCopy("rejected", "Audio was unclear.").detail, /Audio was unclear/);
});

test("migration gates qualification on the voice interview and keeps recordings private", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.gamdir_voice_interviews/);
  assert.match(migration, /'gamdir-interview-recordings'/);
  assert.match(migration, /public\s*=\s*false/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.gamdir_interview_start/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.gamdir_interview_record_answer/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.gamdir_interview_review/);
  assert.match(migration, /voice_interview_exempt/);
  assert.match(migration, /gamdir_written_assessment_is_approved\(p_user_id\)\s+AND\s*\(\s*public\.gamdir_voice_interview_is_approved\(p_user_id\)\s+OR\s+coalesce\(/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.gamdir_interview_review\(uuid, uuid, text, text\) TO service_role/);
  assert.match(source("app/api/admin/interviews/[interviewId]/audio/[index]/route.ts"), /path\.startsWith\(`\$\{interview\.user_id\}\/\$\{interviewId\}\/`\)/);
});

test("the interview is the first gate, documents follow approval, and only a qualified account opens tasks", () => {
  assert.match(source("app/dashboard/assessment/actions.ts"), /redirect\(graded\.passed \? "\/dashboard\?verified=1"/);
  assert.match(source("app/dashboard/assessment/page.tsx"), /gamdir_voice_interview_is_approved[\s\S]*redirect\("\/dashboard\/interview"\)/);
  assert.match(source("app/dashboard/assessment/page.tsx"), /redirect\("\/dashboard\/verify\?error=documents"\)/);
  assert.match(source("app/dashboard/verify/page.tsx"), /gamdir_voice_interview_is_approved[\s\S]*redirect\("\/dashboard\/interview"\)/);
  assert.match(source("app/dashboard/verify/submit/route.ts"), /gamdir_voice_interview_is_approved[\s\S]*redirect\(new URL\("\/dashboard\/interview"/);
  assert.match(source("app/dashboard/tasks/page.tsx"), /redirect\("\/dashboard\/interview"\)/);
  assert.match(source("app/dashboard/tasks/page.tsx"), /redirect\("\/dashboard\/verify"\)/);
  assert.match(source("app/dashboard/tasks/page.tsx"), /redirect\("\/dashboard\/assessment"\)/);
  assert.match(source("app/dashboard/interview/page.tsx"), /if \(interview\.data === true\) redirect\("\/dashboard\/verify"\)/);
  assert.match(source("components/worker/progress-tracker.tsx"), /2xl:grid-cols-6/);
  assert.match(source("app/admin/interviews/page.tsx"), /reviewVoiceInterview/);
  assert.match(source("app/admin/interviews/page.tsx"), /unlock documents/);
  assert.match(source("components/admin/admin-shell.tsx"), /"\/admin\/interviews": "Voice Interviews"/);
});


test("finale is a one-question server-enforced state and audio is retained only 24 hours after review", () => {
  assert.match(finaleMigration, /current_index=5/);
  assert.match(finaleMigration, /final_transcript/);
  assert.match(finaleMigration, /final_question_already_submitted/);
  assert.match(finaleMigration, /v_score\s*>=\s*40/);
  assert.match(finaleMigration, /audio_delete_after=.*24 hours/);
  assert.match(source("app/api/interview/[interviewId]/final-question/route.ts"), /gamdir_interview_final_context/);
  assert.match(source("app/api/interview/[interviewId]/final-question/route.ts"), /gamdir_interview_complete_final/);
  assert.match(source("app/api/cron/interview-audio-cleanup/route.ts"), /audio_deleted_at/);
  assert.match(source("components/interview/interview-studio.tsx"), /utterance\.lang = "en-US"/);
  assert.match(source("components/interview/interview-studio.tsx"), /Voice interviews are securely processed and reviewed by the Gamdir operations team\. All recordings are private, confidential, and reviewed by an authorized administrator\./);
  assert.match(source("components/interview/interview-studio.tsx"), /finaleRef/);
  assert.equal(FINAL_QUESTION_PROMPT, "Thank you for your answers. Before we conclude, do you have one final question for me about the Gamdir platform?");
  assert.equal(FINAL_COMPLETION_MESSAGE, "Thank you. Your interview is complete. An administrator will review your answers shortly. Have a great day.");
  assert.match(source("app/api/interview/[interviewId]/answer/route.ts"), /finalQuestionPrompt: !completed && row\?\.next_index === 5/);
  assert.match(source("components/interview/interview-studio.tsx"), /data\.finalQuestionPrompt \|\| Number\(data\.nextIndex\) >= totalQuestions/);
  assert.match(source("components/interview/interview-studio.tsx"), /FINAL_COMPLETION_MESSAGE/);
  assert.match(source("components/interview/interview-studio.tsx"), /const isFinalPhase = index >= totalQuestions/);
  assert.match(source("components/interview/interview-studio.tsx"), /isFinalPhase \? \{ index: totalQuestions, text: FINAL_QUESTION_PROMPT \}/);
  assert.doesNotMatch(source("components/interview/interview-studio.tsx"), /setFinale\(false\);\s*const finishSubmission/);
});

test("public and worker-facing interview UI contains no vendor names", () => {
  const uiSources = [
    source("app/dashboard/interview/page.tsx"),
    source("components/interview/interview-studio.tsx"),
    source("app/admin/interviews/page.tsx"),
  ].join("\n");
  assert.doesNotMatch(uiSources, /LiveKit|Groq|DeepSeek|Whisper/);
  assert.match(source("app/dashboard/interview/page.tsx"), /Voice interviews are securely processed and reviewed by the Gamdir operations team\. All recordings are private, confidential, and reviewed by an authorized administrator\./);
});
