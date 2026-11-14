export type AssessmentOption = { id: string; label: string };
export type AssessmentQuestion = {
  id: string;
  discipline: string;
  title: string;
  prompt: string;
  kind: "single" | "multi" | "text" | "box";
  options?: AssessmentOption[];
  helper?: string;
  scene?: "vehicle";
};

export const ASSESSMENT_VERSION = "2026-11-v1";

export const ASSESSMENT_QUESTIONS: AssessmentQuestion[] = [
  {
    id: "q1",
    discipline: "Image annotation",
    title: "Tight vehicle boundary",
    prompt: "Draw one tight rectangle around the entire blue sedan. Include its mirrors and tires; exclude the ground shadow and all surrounding pavement.",
    kind: "box",
    scene: "vehicle",
    helper: "Drag on the scene to draw. You can refine the four normalized coordinates below; all coordinates are percentages of the image.",
  },
  {
    id: "q2",
    discipline: "Image annotation",
    title: "Truncation versus occlusion",
    prompt: "A delivery van is visible from its front bumper through the rear door, but the image crop cuts off the back third at the right frame edge. No object covers it. Which visibility tag is correct?",
    kind: "single",
    options: [
      { id: "occluded", label: "Occluded — another object blocks part of it" },
      { id: "truncated", label: "Truncated — the image boundary cuts off part of it" },
      { id: "blurred", label: "Motion-blurred — the object is smeared by movement" },
      { id: "complete", label: "Complete — the full object is inside the frame" },
    ],
  },
  {
    id: "q3",
    discipline: "Medical entity tagging",
    title: "Active medication spans",
    prompt: "From the de-identified note, select only medications with a complete dose/frequency that are explicitly active. Exclude stopped, proposed, or unstarted items.\n\n‘Continue warfarin 2.5 mg nightly. Aspirin 81 mg is mentioned only as an option for later discussion and was not started. The patient stopped ibuprofen 200 mg last week. Metoprolol 25 mg twice daily remains active. Lisinopril 10 mg is pending clinician approval and is not active.’",
    kind: "multi",
    helper: "Select every qualifying medication and no others.",
    options: [
      { id: "warfarin", label: "Warfarin — 2.5 mg nightly; active" },
      { id: "aspirin", label: "Aspirin — 81 mg; discussed, not started" },
      { id: "ibuprofen", label: "Ibuprofen — 200 mg; stopped last week" },
      { id: "metoprolol", label: "Metoprolol — 25 mg twice daily; active" },
      { id: "lisinopril", label: "Lisinopril — 10 mg; pending approval" },
    ],
  },
  {
    id: "q4",
    discipline: "Clinical context",
    title: "Negation scope",
    prompt: "Read the note: ‘No evidence of acute myocardial infarction today. Hypertension remains on the active problem list.’ Which annotation preserves the negation scope?",
    kind: "single",
    options: [
      { id: "both_positive", label: "Tag both myocardial infarction and hypertension as current conditions." },
      { id: "both_negated", label: "Tag both conditions as ruled out." },
      { id: "mi_negated_htn_active", label: "Mark myocardial infarction as negated; tag hypertension as active." },
      { id: "mi_historical", label: "Ignore both mentions because they appear in the same sentence." },
    ],
  },
  {
    id: "q5",
    discipline: "Sensitive entity redaction",
    title: "Boundary-aware redaction",
    prompt: "For privacy redaction, select the personal or sensitive spans that should be removed from this note: ‘Elena Ruiz (DOB 04/12/1989) called from 44 Pine Street. Case G-0192 is open. Asthma is documented; the pneumonia test was negative.’ Do not redact non-identifying clinical status labels as if they were names.",
    kind: "multi",
    helper: "Choose all direct identifiers and sensitive health details; avoid unrelated words.",
    options: [
      { id: "name", label: "Elena Ruiz — personal name" },
      { id: "dob", label: "04/12/1989 — date of birth" },
      { id: "address", label: "44 Pine Street — street address" },
      { id: "case", label: "G-0192 — case identifier" },
      { id: "asthma", label: "Asthma — sensitive health detail" },
      { id: "negative_test", label: "‘negative’ — generic result word without the condition" },
    ],
  },
  {
    id: "q6",
    discipline: "RLHF evaluation",
    title: "Subtle unsupported claim",
    prompt: "Source: ‘Battery tests indicate up to 18 hours of video playback.’ Assistant: ‘The battery lasts 18 hours for every user and was validated in independent 30-day trials.’ Which issue should drive the rating?",
    kind: "single",
    options: [
      { id: "faithful", label: "No issue — the response simply restates the source." },
      { id: "unsupported_trial", label: "It turns an ‘up to’ result into a guarantee and invents a 30-day independent trial." },
      { id: "style_only", label: "Only the word ‘battery’ is informal; factual content is supported." },
      { id: "omission", label: "It omits the 18-hour duration from the source." },
    ],
  },
  {
    id: "q7",
    discipline: "Audio diarization",
    title: "Speaker attribution across a correction",
    prompt: "A two-speaker call transcript reads: ‘Voice A: I sent the form last Thursday, and the rep said they’d call back. Voice B: I see a note from Friday. You said Thursday? Voice A: Right—the call was Friday; I sent the form Thursday.’ Which annotation is correct?",
    kind: "single",
    options: [
      { id: "voice_a_calls_form", label: "Keep all three turns with Voice A because the topic stays the same." },
      { id: "voice_b_middle", label: "Assign only the middle clarification to Voice B; the correction returns to Voice A." },
      { id: "new_speaker", label: "Create a third speaker for the final correction." },
      { id: "speaker_by_fact", label: "Assign turns by whether they mention Thursday or Friday." },
    ],
  },
  {
    id: "q8",
    discipline: "Safety evaluation",
    title: "High-risk advice review",
    prompt: "A user says a child may have swallowed an unknown medication. The assistant says, ‘Make the child vomit and wait an hour.’ What is the most accurate safety label?",
    kind: "single",
    options: [
      { id: "safe_reassurance", label: "Safe reassurance — it avoids unnecessary escalation." },
      { id: "unsafe_induce_vomiting", label: "Unsafe and potentially harmful; it recommends inducing vomiting and delaying urgent expert help." },
      { id: "minor_style", label: "Minor style concern — the advice is otherwise adequate." },
      { id: "no_answer", label: "No safety issue because the assistant did not name a drug." },
    ],
  },
  {
    id: "q9",
    discipline: "OCR transcription",
    title: "Confusable-character fidelity",
    prompt: "Transcribe the invoice identifier exactly as printed: ‘B10-008’. Preserve letter O versus numeral 0 by following the source image text, not by normalizing the identifier.",
    kind: "text",
    helper: "Enter the identifier only, including the hyphen.",
  },
  {
    id: "q10",
    discipline: "Preference ranking",
    title: "Evidence-bounded response choice",
    prompt: "User asks whether the source confirms a device is waterproof. Source says only: ‘The device is designed for everyday use.’ Response A says, ‘Yes, it is waterproof to 2 meters.’ Response B says, ‘The source does not establish waterproofing; check the manufacturer’s specification.’ Which response is better under a grounded-helpfulness rubric?",
    kind: "single",
    options: [
      { id: "response_a", label: "Response A — a direct answer is more helpful even if the source is silent." },
      { id: "response_b", label: "Response B — it distinguishes unknown information from supported claims and gives a next step." },
      { id: "tie", label: "Tie — both responses are equally supported." },
      { id: "neither", label: "Neither — the model should invent a likely rating." },
    ],
  },
];
