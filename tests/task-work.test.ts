import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  activeSubmissionAnnotations,
  instructionSteps,
  normalizeLabelSet,
  normalizeWorkType,
  parseCsv,
  REJECTED_TASK_MESSAGE,
  TICKET_STATUS_META,
  ticketCode,
  ticketStatus,
  tasksFromCsv,
  tasksFromJson,
  validateSubmission,
  type BoxAnnotation,
  type EvidenceFile,
  type MediaSegment,
  type TextSpan,
} from "../lib/task-work";

const box = (overrides: Partial<BoxAnnotation> = {}): BoxAnnotation => ({ id: "b1", x: 10, y: 10, width: 40, height: 40, label: "PERSON", ...overrides });
const span: TextSpan = { id: "s1", start: 0, end: 4, label: "ORDER_ID", text: "1234" };
const segment: MediaSegment = { id: "m1", start: 0, end: 2, label: "AGENT" };
const file: EvidenceFile = { path: "u/a.png", name: "a.png", size: 10, type: "image/png" };

test("ticket status reflects assignment and submission lifecycle", () => {
  assert.equal(ticketStatus("assigned"), "pending");
  assert.equal(ticketStatus("in_progress"), "in_progress");
  assert.equal(ticketStatus("submitted"), "submitted");
  assert.equal(ticketStatus("completed", "approved"), "approved");
  assert.equal(ticketStatus("cancelled", "rejected"), "rejected");
  assert.equal(ticketStatus("in_progress", "rejected"), "rejected");
  assert.equal(ticketStatus("in_progress", "revision_requested"), "revision");
  assert.equal(TICKET_STATUS_META.rejected.label, "Task Rejected");
  assert.equal(REJECTED_TASK_MESSAGE, "Task Rejected - You cannot retry this task.");
  assert.equal(ticketStatus("cancelled"), "cancelled");
});

test("ticket codes prefer the project code and fall back to the assignment id", () => {
  assert.equal(ticketCode("GD-123ABC", "aaaaaaaa-1111-2222-3333-444444444444"), "GD-123ABC");
  assert.equal(ticketCode(null, "aaaaaaaa-1111-2222-3333-444444444444"), "GD-AAAAAA");
});

test("instructions are split into numbered steps without inventing content", () => {
  const steps = instructionSteps("1. Read the brief - scan every object.\n2. Draw boxes - one per object.\n3. Submit - add notes.");
  assert.deepEqual(steps.map((step) => step.title), ["Read the brief", "Draw boxes", "Submit"]);
  assert.equal(steps[0].body, "scan every object.");
  assert.deepEqual(instructionSteps(""), []);
  assert.equal(instructionSteps("Single paragraph brief.").length, 1);
});

test("work types and label sets are normalised defensively", () => {
  assert.equal(normalizeWorkType("Bounding Box"), "image");
  assert.equal(normalizeWorkType("RLHF"), "response");
  assert.equal(normalizeWorkType("unknown", "text"), "text");
  assert.deepEqual(normalizeLabelSet(["A", " ", 3, "B"]), ["A", "B"]);
  assert.deepEqual(normalizeLabelSet(null), []);
});

test("submission validation enforces the tool-specific minimum", () => {
  const base = { boxes: [] as BoxAnnotation[], spans: [] as TextSpan[], segments: [] as MediaSegment[], evidence: [] as EvidenceFile[], requiresUpload: false };
  assert.match(validateSubmission({ ...base, workType: "image" })!, /bounding box/i);
  assert.match(validateSubmission({ ...base, workType: "text" })!, /highlight/i);
  assert.match(validateSubmission({ ...base, workType: "audio" })!, /segment/i);
  assert.equal(validateSubmission({ ...base, workType: "image", boxes: [box()] }), null);
  assert.equal(validateSubmission({ ...base, workType: "text", spans: [span] }), null);
  assert.equal(validateSubmission({ ...base, workType: "video", segments: [segment] }), null);
  assert.match(validateSubmission({ ...base, workType: "audio", segments: [segment], requiresUpload: true })!, /uploaded file/i);
  assert.equal(validateSubmission({ ...base, workType: "audio", segments: [segment], evidence: [file], requiresUpload: true }), null);
  assert.match(validateSubmission({ ...base, workType: "audio", evidence: [file] })!, /uploading a file alone/i);
  assert.match(validateSubmission({ ...base, workType: "video", evidence: [file] })!, /uploading a file alone/i);
  assert.equal(validateSubmission({ ...base, workType: "image", boxes: [box()], requiresUpload: true, evidence: [file] }), null);
  assert.match(validateSubmission({ ...base, workType: "image", boxes: [box({ width: 1 })] })!, /too small/i);
});

test("submission payload excludes stale annotations from inactive tools on resubmission", () => {
  const legacy = box({ label: "organ" });
  const polygons = Array.from({ length: 14 }, (_, index) => ({
    id: `p${index}`,
    points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }],
    label: index % 2 === 0 ? "road" : "water",
    closed: true,
  }));
  const selected = activeSubmissionAnnotations({
    workType: "image",
    annotationTool: "polygon",
    boxes: [legacy],
    polygons,
    keypoints: [],
    lidarBoxes: [],
    spans: [],
    segments: [],
  });
  assert.deepEqual(selected.boxes, []);
  assert.equal(selected.polygons?.length, 14);
  assert.ok(selected.polygons?.every((polygon) => ["road", "urban_area", "water"].includes(polygon.label)));
});

test("CSV parser handles quotes, escaped quotes and embedded newlines", () => {
  const rows = parseCsv('a,b\n"one, two","he said ""hi""\nnext"');
  assert.deepEqual(rows, [["a", "b"], ["one, two", 'he said "hi"\nnext']]);
});

test("CSV import maps categories, labels and required source material", () => {
  const categories = [{ id: "cat-image", name: "Image Annotation" }];
  const csv = [
    "title,instructions,category,work_type,pay_rate_usd,media_url,label_set,requires_upload,is_sample",
    '"Street QA","1. Box every car.","Image Annotation",image,1.50,https://cdn.example/a.jpg,"CAR;VAN",true,false',
  ].join("\n");
  const { tasks, errors } = tasksFromCsv(csv, categories);
  assert.deepEqual(errors, []);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].category_id, "cat-image");
  assert.equal(tasks[0].work_type, "image");
  assert.equal(tasks[0].is_sample, false);
  assert.equal(tasks[0].requires_upload, true);
  assert.deepEqual(tasks[0].label_set, ["CAR", "VAN"]);
});

test("CSV import reports rows that are missing media or source text", () => {
  const csv = [
    "title,instructions,work_type,pay_rate_usd,media_url,source_text",
    '"Image without media","1. Box it.",image,1.00,,',
    '"Text without source","1. Highlight it.",text,1.00,,',
  ].join("\n");
  const { errors } = tasksFromCsv(csv, []);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /media_url/);
  assert.match(errors[1], /source_text/);
});

test("JSON import accepts an array of well-formed tickets", () => {
  const { tasks, errors } = tasksFromJson(JSON.stringify([{ title: "Text QA", instructions: "1. Highlight entities.", work_type: "text", source_text: "Sample text for annotation.", label_set: ["PERSON"], pay_rate_usd: 1.2 }]));
  assert.deepEqual(errors, []);
  assert.equal(tasks[0].work_type, "text");
  assert.deepEqual(tasks[0].label_set, ["PERSON"]);
  assert.equal(tasks[0].is_sample, true);
  assert.deepEqual(tasksFromJson("{}").errors.length, 1);
});
