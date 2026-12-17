import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  INTERVIEW_MAX_ANSWER_SECONDS,
  INTERVIEW_MAX_ATTEMPTS,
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
  interviewAttemptsLocked,
  interviewAttemptsRemaining,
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

test("voice interview policy fixes five questions, a 45-second answer window and an 80/100 pass bar", () => {
  assert.equal(INTERVIEW_QUESTION_COUNT, 5);
  assert.equal(INTERVIEW_MAX_ANSWER_SECONDS, 45);
  assert.equal(answerWindowMs(), 45_000);
  assert.equal(minimumAnswerMs(), 8_000);
  assert.equal(INTERVIEW_PASS_SCORE, 80);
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
  assert.equal(recommendationFor(79.9), "reject");
  assert.equal(recommendationFor(80), "approve");
  assert.equal(scoreBand(null).label, "Awaiting score");
  assert.equal(scoreBand(88).label, "Excellent");
  assert.equal(scoreBand(42).label, "Below the bar");
  assert.equal(scoreBand(55).label, "Needs review");
  assert.equal(scoreBand(20).label, "Below the bar");
  assert.equal(interviewApproved("approved"), true);
  assert.equal(interviewApproved("pending_review"), false);
  assert.equal(interviewApproved(null), false);
});

test("the interview auto-approves at 80 and locks after 10 lifetime attempts", () => {
  assert.equal(INTERVIEW_MAX_ATTEMPTS, 10);
  assert.equal(interviewAttemptsRemaining(0), 10);
  assert.equal(interviewAttemptsRemaining(3), 7);
  assert.equal(interviewAttemptsRemaining(10), 0);
  assert.equal(interviewAttemptsRemaining(Number.NaN), 10);
  assert.equal(interviewAttemptsLocked(9), false);
  assert.equal(interviewAttemptsLocked(10), true);
  assert.equal(interviewAttemptsLocked(12), true);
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
  assert.match(statusCopy("pending_review").detail, /80\/100|administrator/i);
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
  assert.match(source("supabase/migrations/202612130005_voice_and_documents_only.sql"), /gamdir_voice_interview_is_approved/);
  assert.doesNotMatch(source("supabase/migrations/202612130005_voice_and_documents_only.sql"), /gamdir_written_assessment_is_approved/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.gamdir_interview_review\(uuid, uuid, text, text\) TO service_role/);
  assert.match(source("app/api/admin/interviews/[interviewId]/audio/[index]/route.ts"), /path\.startsWith\(`\$\{interview\.user_id\}\/\$\{interviewId\}\/`\)/);
});

test("the interview is the first gate, documents follow approval, and only a qualified account opens tasks", () => {
  assert.match(source("app/dashboard/assessment/page.tsx"), /redirect\("\/dashboard"\)/);
  assert.match(source("app/dashboard/verify/page.tsx"), /gamdir_voice_interview_is_approved[\s\S]*redirect\("\/dashboard\/interview"\)/);
  assert.match(source("app/dashboard/verify/page.tsx"), /gamdir_voice_interview_is_approved[\s\S]*redirect\("\/dashboard\/interview"\)/);
  assert.match(source("app/dashboard/verify/submit/route.ts"), /gamdir_voice_interview_is_approved[\s\S]*redirect\(new URL\("\/dashboard\/interview"/);
  assert.match(source("app/dashboard/tasks/page.tsx"), /redirect\("\/dashboard\/verify"\)/);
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
  assert.match(source("components/interview/interview-studio.tsx"), /Voice interviews are processed by our AI interviewer and scored automatically\./);
  assert.match(source("components/interview/interview-studio.tsx"), /finaleRef/);
  assert.equal(FINAL_QUESTION_PROMPT, "Thank you for your answers. Before we conclude, do you have one final question for me about the Gamdir platform?");
  assert.equal(FINAL_COMPLETION_MESSAGE, "Thank you. Your interview is complete. Your result is being prepared now. Have a great day.");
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
  assert.match(source("app/dashboard/interview/page.tsx"), /Voice interviews are processed by our AI interviewer and scored automatically\./);
});

test("interview speech requires an explicit audio tap and cannot advance to recording after playback fails", () => {
  const studio = source("components/interview/interview-studio.tsx");
  assert.match(studio, /Tap to enable audio/);
  assert.match(studio, /Audio and microphone are ready\. The first question will play, then recording starts automatically\./);
  assert.match(studio, /startSpeechPlayback\(synth, utterance, text\.length\)\.then\(\(result\) =>/);
  assert.match(studio, /if \(result === "ended"\) finish\(\);\s*else fail\(\);/);
  assert.doesNotMatch(studio, /voiceOnRef|toggleVoice/);
  assert.match(studio, /Your microphone has not started/);
  assert.match(studio, /Tap to enable audio and replay/);
  assert.match(studio, /speechRetryRef\.current = \{ text, onDone \}/);
  assert.match(studio, /speechRetryRef\.current = null/);
});

test("the interview uses one microphone capture path: getUserMedia → MediaRecorder, never a second recognizer", () => {
  const studio = source("components/interview/interview-studio.tsx");
  assert.match(studio, /Enable microphone/);
  assert.match(studio, /aria-label="Select microphone"/);
  assert.match(studio, /navigator\.mediaDevices\.getUserMedia\(audioConstraints\(/);
  assert.match(studio, /window\.isSecureContext === true/);
  assert.match(studio, /micEnvironmentStatus\(/);
  assert.match(studio, /speechGate\(/);
  assert.match(studio, /ensureMicrophone/);
  assert.match(studio, /addEventListener\("devicechange"/);
  assert.match(studio, /new MediaRecorder\(streamRef\.current/);
  // The recorder must never be gated by the client-side level meter.
  assert.doesNotMatch(studio, /!spokeRef\.current/);
  assert.doesNotMatch(studio, /spokeRef/);
  // No second capture path: neither the room microphone nor SpeechRecognition.
  assert.doesNotMatch(studio, /setMicrophoneEnabled/);
  assert.doesNotMatch(studio, /SpeechRecognition/);
  assert.doesNotMatch(studio, /audioCaptureDefaults/);
  assert.match(studio, /roomRef\.current = room;\s*room\.on\(RoomEvent\.Disconnected/);
  assert.match(studio, /report\("room_failed"/);
});

const overhaulMigration = source("supabase/migrations/202612130001_access_control_auto_interview_permanent_rejection.sql");

test("interview migration auto-decides at 40/100 and enforces ten lifetime attempts", () => {
  assert.match(overhaulMigration, /IF v_score >= 40 THEN/);
  assert.match(overhaulMigration, /v_status := 'approved'/);
  assert.match(overhaulMigration, /v_status := 'rejected'/);
  assert.match(overhaulMigration, /auto_approved = \(v_status = 'approved'\)/);
  assert.match(overhaulMigration, /interval '24 hours'/);
  assert.match(overhaulMigration, /v_used >= 10 OR v_failed >= 10/);
  assert.match(overhaulMigration, /interview_attempts_exhausted/);
  assert.match(overhaulMigration, /attempts_remaining integer, locked boolean/);
});

test("final-question API surfaces the automatic result and attempt state", () => {
  const route = source("app/api/interview/[interviewId]/final-question/route.ts");
  assert.match(route, /result\?\.status === "approved"/);
  assert.match(route, /autoApproved: result\?\.auto_approved === true/);
  assert.match(route, /attemptsRemaining/);
  assert.match(route, /locked: result\?\.locked === true/);
  assert.match(source("app/api/interview/start/route.ts"), /interview_attempts_exhausted/);
  const studio = source("components/interview/interview-studio.tsx");
  assert.match(studio, /Pending administrator review/);
  assert.match(studio, /Continue to document upload/);
  assert.match(studio, /permanently locked/);
  assert.match(source("app/dashboard/interview/page.tsx"), /getInterviewAttemptUsage/);
  assert.match(source("app/dashboard/interview/page.tsx"), /attemptsLocked/);
});

test("task rejection migration is terminal and blocks reassignment", () => {
  assert.match(overhaulMigration, /SET status = 'cancelled', updated_at = v_now/);
  assert.match(overhaulMigration, /submission.status = 'rejected'/);
  assert.match(overhaulMigration, /task_rejected_permanent/);
  assert.match(source("app/admin/actions.ts"), /task_rejected_permanent/);
  assert.match(source("components/worker/task-ticket.tsx"), /REJECTED_TASK_MESSAGE/);
  assert.match(source("app/dashboard/page.tsx"), /Task Rejected - You cannot retry/);
  assert.match(source("app/admin/review/[submissionId]/page.tsx"), /Reject permanently/);
});
