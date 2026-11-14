import "server-only";

import { ASSESSMENT_QUESTIONS } from "@/lib/assessment";

type Box = { x: number; y: number; width: number; height: number };

const ANSWER_KEY: Record<string, string | string[] | Box> = {
  q1: { x: 29, y: 46, width: 44, height: 25 },
  q2: "truncated",
  q3: ["warfarin", "metoprolol"],
  q4: "mi_negated_htn_active",
  q5: ["name", "dob", "address", "case", "asthma"],
  q6: "unsupported_trial",
  q7: "voice_b_middle",
  q8: "unsafe_induce_vomiting",
  q9: "B10-008",
  q10: "response_b",
};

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

function isCorrect(id: string, key: string | string[] | Box, formData: FormData) {
  const question = ASSESSMENT_QUESTIONS.find((item) => item.id === id);
  if (!question) return false;

  if (question.kind === "box" && typeof key === "object" && !Array.isArray(key)) {
    const box = toBox(formData, id);
    if (!box) return false;
    const edges = [
      Math.abs(box.x - key.x),
      Math.abs(box.y - key.y),
      Math.abs(box.x + box.width - key.x - key.width),
      Math.abs(box.y + box.height - key.y - key.height),
    ];
    return iou(box, key) >= 0.92 && edges.every((edge) => edge <= 2);
  }

  if (question.kind === "multi" && Array.isArray(key)) {
    const selected = formData.getAll(`answer_${id}`).map(String).sort();
    const expected = [...key].sort();
    return selected.length === expected.length && selected.every((value, index) => value === expected[index]);
  }

  const answer = String(formData.get(`answer_${id}`) ?? "").slice(0, 500);
  if (typeof key !== "string") return false;
  if (id === "q9") return answer.trim() === key;
  return normalized(answer) === normalized(key);
}

export function gradeAssessment(formData: FormData) {
  const answers: Record<string, string | string[]> = {};
  let score = 0;

  for (const question of ASSESSMENT_QUESTIONS) {
    if (question.kind === "multi") {
      answers[question.id] = formData.getAll(`answer_${question.id}`).map((item) => String(item).slice(0, 120));
    } else if (question.kind === "box") {
      const box = Object.fromEntries(["x", "y", "width", "height"].map((key) => [key, String(formData.get(`box_${question.id}_${key}`) ?? "").slice(0, 12)]));
      answers[question.id] = JSON.stringify(box);
    } else {
      answers[question.id] = String(formData.get(`answer_${question.id}`) ?? "").slice(0, 500);
    }
    if (isCorrect(question.id, ANSWER_KEY[question.id], formData)) score += 1;
  }

  return { score, passed: score >= 9, answers };
}
