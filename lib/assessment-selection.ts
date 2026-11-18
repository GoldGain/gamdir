import { randomInt } from "node:crypto";
import { ASSESSMENT_BANK, ASSESSMENT_BANK_BY_ID, ASSESSMENT_GROUPS } from "@/lib/assessment";

// One question from each available discipline, plus one randomly selected extra.
// All selections avoid the immediately preceding attempt when possible.
export function selectAssessmentQuestionIds(previousIds: readonly string[] = []): string[] {
  const previous = new Set(previousIds);
  const selected: string[] = [];
  for (const group of ASSESSMENT_GROUPS) {
    const pool = ASSESSMENT_BANK.filter((q) => q.group === group && !previous.has(q.id));
    if (!pool.length) throw new Error(`Assessment group has no unused questions: ${group}`);
    selected.push(pool[randomInt(pool.length)].id);
  }
  const extra = ASSESSMENT_BANK.filter((q) => !previous.has(q.id) && !selected.includes(q.id));
  if (!extra.length) throw new Error("No unused assessment question available.");
  selected.push(extra[randomInt(extra.length)].id);
  for (let index = selected.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [selected[index], selected[swapIndex]] = [selected[swapIndex], selected[index]];
  }
  return selected;
}

export function isValidAssessmentQuestionSet(questionIds: readonly string[]): boolean {
  if (questionIds.length !== 10 || new Set(questionIds).size !== 10) return false;
  const questions = questionIds.map((id) => ASSESSMENT_BANK_BY_ID.get(id));
  if (questions.some((q) => !q || q.kind !== "single" || !q.options?.length)) return false;
  const groups = new Set(questions.map((q) => q!.group));
  return ASSESSMENT_GROUPS.every((group) => groups.has(group));
}

export function getAssessmentQuestions(questionIds: readonly string[]) {
  if (!isValidAssessmentQuestionSet(questionIds)) throw new Error("Invalid assessment challenge question set.");
  return questionIds.map((id) => ASSESSMENT_BANK_BY_ID.get(id)!);
}
