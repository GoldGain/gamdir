import { after, test } from "node:test";
import assert from "node:assert/strict";
import { ASSESSMENT_BANK, ASSESSMENT_GROUPS } from "@/lib/assessment";
import { getAssessmentQuestions, isValidAssessmentQuestionSet, selectAssessmentQuestionIds } from "@/lib/assessment-selection";

const originalKeyset = process.env.GAMDIR_ASSESSMENT_KEYSET;

after(() => {
  if (originalKeyset === undefined) delete process.env.GAMDIR_ASSESSMENT_KEYSET;
  else process.env.GAMDIR_ASSESSMENT_KEYSET = originalKeyset;
});

test("bank has three synthetic variants in every assessment discipline", () => {
  assert.equal(ASSESSMENT_BANK.length, 30);
  for (const group of ASSESSMENT_GROUPS) {
    assert.equal(ASSESSMENT_BANK.filter((question) => question.group === group).length, 3);
  }
});

test("challenge selection is stratified and never repeats a prior-round item", () => {
  const first = selectAssessmentQuestionIds();
  const second = selectAssessmentQuestionIds(first);
  assert.equal(first.length, 10);
  assert.equal(second.length, 10);
  assert.equal(new Set(second).size, 10);
  assert.equal(isValidAssessmentQuestionSet(first), true);
  assert.equal(isValidAssessmentQuestionSet(second), true);
  assert.equal(second.some((id) => first.includes(id)), false);
  assert.equal(new Set(getAssessmentQuestions(second).map((question) => question.group)).size, 10);
});

test("question bank produces varied challenge sets", () => {
  const sets = new Set(Array.from({ length: 80 }, () => selectAssessmentQuestionIds().sort().join("|")));
  assert.ok(sets.size > 8, `expected multiple randomized forms, got ${sets.size}`);
});

test("invalid question sets are rejected before grading", () => {
  assert.equal(isValidAssessmentQuestionSet(["not-a-question"]), false);
  assert.throws(() => getAssessmentQuestions(["not-a-question"]));
});

test("grader fails closed with a test-only key and records only submitted responses", async () => {
  process.env.GAMDIR_ASSESSMENT_KEYSET = JSON.stringify(Object.fromEntries(ASSESSMENT_BANK.map((question) => [question.id, "__test_only_wrong_key__"])));
  const { gradeAssessment } = await import("@/lib/assessment-grade");
  const ids = selectAssessmentQuestionIds();
  const result = gradeAssessment(ids, new FormData());
  assert.equal(result.score, 0);
  assert.equal(result.passed, false);
  assert.equal(result.answers.length, 10);
  assert.equal(result.answers.every((answer) => answer.correct === false), true);
  assert.equal(result.answers.every((answer) => "response" in answer && !("key" in answer)), true);
});
