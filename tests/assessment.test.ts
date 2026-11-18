import { after, test } from "node:test";
import assert from "node:assert/strict";
import { ASSESSMENT_BANK, ASSESSMENT_GROUPS } from "@/lib/assessment";
import { getAssessmentQuestions, isValidAssessmentQuestionSet, selectAssessmentQuestionIds } from "@/lib/assessment-selection";

const originalKeyset = process.env.GAMDIR_ASSESSMENT_KEYSET;
after(() => { if (originalKeyset === undefined) delete process.env.GAMDIR_ASSESSMENT_KEYSET; else process.env.GAMDIR_ASSESSMENT_KEYSET = originalKeyset; });

test("bank contains only single-choice scenarios, reusing existing private key IDs", () => {
  assert.equal(ASSESSMENT_BANK.length, 27);
  assert.equal(ASSESSMENT_GROUPS.length, 9);
  for (const group of ASSESSMENT_GROUPS) assert.equal(ASSESSMENT_BANK.filter((q) => q.group === group).length, 3);
  assert.ok(ASSESSMENT_BANK.every((q) => q.kind === "single" && q.options && q.options.length >= 3 && q.id.startsWith("v2_")));
});
test("challenge has ten varied single-choice items and avoids the prior attempt", () => {
  const first = selectAssessmentQuestionIds();
  const second = selectAssessmentQuestionIds(first);
  assert.equal(first.length, 10);
  assert.equal(new Set(first).size, 10);
  assert.equal(isValidAssessmentQuestionSet(first), true);
  assert.equal(isValidAssessmentQuestionSet(second), true);
  assert.equal(second.some((id) => first.includes(id)), false);
  assert.equal(new Set(getAssessmentQuestions(second).map((q) => q.group)).size, 9);
  assert.throws(() => getAssessmentQuestions(["not-a-question"]));
});
test("8/10 passes; 7/10 fails, old array keys work, and malformed answers fail closed", async () => {
  const questions = getAssessmentQuestions(selectAssessmentQuestionIds());
  const testKey = Object.fromEntries(questions.map((q) => {
    const option = q.options![0].id;
    return [q.id, option.includes("|") ? option.split("|").reverse() : option];
  }));
  process.env.GAMDIR_ASSESSMENT_KEYSET = JSON.stringify(testKey);
  const { gradeAssessment } = await import("@/lib/assessment-grade");
  const answers = (correct: number) => {
    const form = new FormData();
    questions.forEach((q, index) => form.set(`answer_${q.id}`, q.options![index < correct ? 0 : 1].id));
    return form;
  };
  const ids = questions.map((q) => q.id);
  const eight = gradeAssessment(ids, answers(8));
  assert.equal(eight.score, 8); assert.equal(eight.passed, true);
  assert.equal(gradeAssessment(ids, answers(7)).passed, false);
  assert.ok(eight.answers.every((answer) => !Object.hasOwn(answer, "key")));
  const duplicate = answers(10); duplicate.append(`answer_${ids[0]}`, questions[0].options![1].id);
  assert.throws(() => gradeAssessment(ids, duplicate), /invalid_assessment_response/);
  const invalid = answers(10); invalid.set(`answer_${ids[0]}`, "not-an-option");
  assert.throws(() => gradeAssessment(ids, invalid), /invalid_assessment_response/);
  assert.throws(() => gradeAssessment(ids, new FormData()), /invalid_assessment_response/);
  delete process.env.GAMDIR_ASSESSMENT_KEYSET;
  assert.throws(() => gradeAssessment(ids, answers(10)), /not configured/);
});
