import { randomInt } from "node:crypto";
import { ASSESSMENT_BANK, ASSESSMENT_BANK_BY_ID, ASSESSMENT_GROUPS, type AssessmentGroup } from "@/lib/assessment";

export function selectAssessmentQuestionIds(previousIds: readonly string[] = []): string[] {
  const previous = new Set(previousIds);
  const selected: string[] = [];

  for (const group of ASSESSMENT_GROUPS) {
    const candidates = ASSESSMENT_BANK.filter((question) => question.group === group && !previous.has(question.id));
    const pool = candidates.length ? candidates : ASSESSMENT_BANK.filter((question) => question.group === group);
    if (!pool.length) throw new Error(`Assessment group has no questions: ${group}`);
    selected.push(pool[randomInt(pool.length)].id);
  }

  for (let index = selected.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [selected[index], selected[swapIndex]] = [selected[swapIndex], selected[index]];
  }
  return selected;
}

export function isValidAssessmentQuestionSet(questionIds: readonly string[]): boolean {
  if (questionIds.length !== ASSESSMENT_GROUPS.length || new Set(questionIds).size !== questionIds.length) return false;
  const questions = questionIds.map((id) => ASSESSMENT_BANK_BY_ID.get(id));
  if (questions.some((question) => !question)) return false;
  const groups = new Set(questions.map((question) => question!.group as AssessmentGroup));
  return groups.size === ASSESSMENT_GROUPS.length && ASSESSMENT_GROUPS.every((group) => groups.has(group));
}

export function getAssessmentQuestions(questionIds: readonly string[]) {
  if (!isValidAssessmentQuestionSet(questionIds)) throw new Error("Invalid assessment challenge question set.");
  return questionIds.map((id) => ASSESSMENT_BANK_BY_ID.get(id)!);
}
