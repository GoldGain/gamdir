import "server-only";
import { ASSESSMENT_BANK_BY_ID } from "@/lib/assessment";
import { getAssessmentQuestions } from "@/lib/assessment-selection";

type Answer = string | string[];
function answerKeyset(): Record<string, Answer> {
  const raw = process.env.GAMDIR_ASSESSMENT_KEYSET;
  if (!raw) throw new Error("The private Gamdir assessment keyset is not configured.");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("The private Gamdir assessment keyset is invalid JSON."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("The private Gamdir assessment keyset is invalid.");
  return parsed as Record<string, Answer>;
}
function keyMatchesResponse(key: Answer, response: string): boolean {
  if (Array.isArray(key)) {
    const actual = response.split("|").sort();
    const expected = [...key].sort();
    return actual.length === expected.length && actual.every((value, i) => value === expected[i]);
  }
  return typeof key === "string" && key === response;
}
export function gradeAssessment(questionIds: readonly string[], formData: FormData) {
  const questions = getAssessmentQuestions(questionIds);
  const keys = answerKeyset();
  const answers = questions.map((question) => {
    const key = keys[question.id];
    if (!(typeof key === "string" || (Array.isArray(key) && key.every((part) => typeof part === "string"))) ||
        !question.options?.some((option) => keyMatchesResponse(key, option.id))) {
      throw new Error(`The private assessment keyset is invalid for ${question.id}.`);
    }
    const submitted = formData.getAll(`answer_${question.id}`);
    if (submitted.length !== 1 || typeof submitted[0] !== "string" || !question.options.some((option) => option.id === submitted[0])) {
      throw new Error("invalid_assessment_response");
    }
    const response = submitted[0] as string;
    return { question_id: question.id, group: question.group, discipline: question.discipline, title: question.title, prompt: question.prompt, response, correct: keyMatchesResponse(key, response) };
  });
  const score = answers.reduce((total, answer) => total + Number(answer.correct), 0);
  return { score, passed: score >= 8, answers };
}
export function isPublicQuestionId(questionId: string) { return ASSESSMENT_BANK_BY_ID.has(questionId); }
