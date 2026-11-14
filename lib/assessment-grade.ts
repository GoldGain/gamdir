import "server-only";

import { ASSESSMENT_BANK_BY_ID, type AssessmentQuestion } from "@/lib/assessment";
import { getAssessmentQuestions } from "@/lib/assessment-selection";

type Box = { x: number; y: number; width: number; height: number };
type Answer = string | string[] | Box;

function answerKeyset(): Record<string, Answer> {
  const raw = process.env.GAMDIR_ASSESSMENT_KEYSET;
  if (!raw) throw new Error("The private Gamdir assessment keyset is not configured.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("The private Gamdir assessment keyset is invalid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("The private Gamdir assessment keyset is invalid.");
  return parsed as Record<string, Answer>;
}

function normalized(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function toBox(formData: FormData, id: string): Box | null {
  const values = ["x", "y", "width", "height"].map((key) => Number(formData.get(`box_${id}_${key}`)));
  if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 100)) return null;
  const [x, y, width, height] = values;
  if (width <= 0 || height <= 0 || x + width > 100 || y + height > 100) return null;
  return { x, y, width, height };
}

function iou(a: Box, b: Box) {
  const intersectionWidth = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const intersectionHeight = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const intersection = intersectionWidth * intersectionHeight;
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}

function selectedValues(formData: FormData, question: AssessmentQuestion): string | string[] | Box {
  if (question.kind === "box") return toBox(formData, question.id) ?? { x: -1, y: -1, width: -1, height: -1 };
  if (question.kind === "multi") return formData.getAll(`answer_${question.id}`).slice(0, 20).map((item) => String(item).slice(0, 120));
  return String(formData.get(`answer_${question.id}`) ?? "").slice(0, 500);
}

function isCorrect(question: AssessmentQuestion, key: Answer, response: string | string[] | Box) {
  if (question.kind === "box" && typeof key === "object" && !Array.isArray(key)) {
    if (!response || typeof response !== "object" || Array.isArray(response) || response.x < 0) return false;
    const edges = [
      Math.abs(response.x - key.x),
      Math.abs(response.y - key.y),
      Math.abs(response.x + response.width - key.x - key.width),
      Math.abs(response.y + response.height - key.y - key.height),
    ];
    return iou(response, key) >= 0.92 && edges.every((edge) => edge <= 2);
  }
  if (question.kind === "multi" && Array.isArray(key) && Array.isArray(response)) {
    const selected = [...response].sort();
    const expected = [...key].sort();
    return selected.length === expected.length && new Set(selected).size === selected.length && selected.every((value, index) => value === expected[index]);
  }
  if (typeof key !== "string" || typeof response !== "string") return false;
  if (question.kind === "text") return response.trim() === key;
  return normalized(response) === normalized(key);
}

function responseForAudit(question: AssessmentQuestion, response: string | string[] | Box) {
  if (question.kind === "box") return response;
  if (question.kind === "multi") return Array.isArray(response) ? response : [];
  return typeof response === "string" ? response : "";
}

export function gradeAssessment(questionIds: readonly string[], formData: FormData) {
  const questions = getAssessmentQuestions(questionIds);
  const keys = answerKeyset();
  const auditAnswers = questions.map((question) => {
    const key = keys[question.id];
    if (!key) throw new Error(`The private assessment keyset is missing ${question.id}.`);
    const response = selectedValues(formData, question);
    return {
      question_id: question.id,
      group: question.group,
      discipline: question.discipline,
      title: question.title,
      prompt: question.prompt,
      response: responseForAudit(question, response),
      correct: isCorrect(question, key, response),
    };
  });
  const score = auditAnswers.reduce((total, answer) => total + Number(answer.correct), 0);
  return { score, passed: score >= 9, answers: auditAnswers };
}

export function isPublicQuestionId(questionId: string) {
  return ASSESSMENT_BANK_BY_ID.has(questionId);
}
