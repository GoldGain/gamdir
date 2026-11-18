export type AssessmentOption = { id: string; label: string };
export type AssessmentGroup =
  | "visual_boundary"
  | "visibility"
  | "medical_entities"
  | "clinical_scope"
  | "privacy"
  | "grounded_claims"
  | "diarization"
  | "safety"
  | "ocr"
  | "preference";

export type AssessmentQuestion = {
  id: string;
  group: AssessmentGroup;
  discipline: string;
  title: string;
  prompt: string;
  kind: "single" | "multi" | "text" | "box";
  options?: AssessmentOption[];
  helper?: string;
  scene?: "vehicle" | "parcel" | "pedestrian";
};

export const ASSESSMENT_VERSION = "2026-11-v3";
export const ASSESSMENT_GROUPS: AssessmentGroup[] = [
  "visibility",
  "medical_entities",
  "clinical_scope",
  "privacy",
  "grounded_claims",
  "diarization",
  "safety",
  "ocr",
  "preference",
];

// Public prompt bank only. Correct answers are held in the Vercel environment, never in source control.
const ORIGINAL_BANK: AssessmentQuestion[] = [
  {
    id: "v2_box_vehicle", group: "visual_boundary", discipline: "Image annotation", title: "Tight vehicle boundary",
    prompt: "Draw one tight rectangle around the entire blue sedan. Include both mirrors and the visible tires; exclude the ground shadow, road, and surrounding pavement.",
    kind: "box", scene: "vehicle", helper: "Drag around the visible object or refine the normalized coordinates. The canvas uses 0–100 percentages.",
  },
  {
    id: "v2_box_parcel", group: "visual_boundary", discipline: "Image annotation", title: "Package boundary under perspective",
    prompt: "Draw a tight rectangle around the entire taped cardboard parcel. Include every visible corner of the parcel; exclude the floor shadow and the label's surrounding table.",
    kind: "box", scene: "parcel", helper: "Follow the package silhouette, not its shadow. Coordinates are normalized percentages.",
  },
  {
    id: "v2_box_pedestrian", group: "visual_boundary", discipline: "Image annotation", title: "Pedestrian extent",
    prompt: "Draw one box around the full visible pedestrian, including the head, arms, and feet. Do not include the crosswalk or the person's shadow.",
    kind: "box", scene: "pedestrian", helper: "Use the visible silhouette only. Coordinates are normalized percentages.",
  },

  {
    id: "v2_vis_cut", group: "visibility", discipline: "Image annotation", title: "Frame truncation versus occlusion",
    prompt: "A delivery van is visible from its front bumper through the rear door, but the crop cuts off its back third at the right image edge. Nothing covers it. Which visibility label is correct?",
    kind: "single", options: [
      { id: "occluded", label: "Occluded — another object blocks part of the van." },
      { id: "truncated", label: "Truncated — the image boundary cuts the object off." },
      { id: "blurred", label: "Motion-blurred — movement smears the object's edges." },
      { id: "complete", label: "Complete — the whole van is inside the frame." },
    ],
  },
  {
    id: "v2_vis_block", group: "visibility", discipline: "Image annotation", title: "Object partly blocked by a hand",
    prompt: "A hand covers the right half of a bottle. The photo continues well beyond the hand and bottle on every side; the image border cuts off neither. How should the bottle's visibility be described?",
    kind: "single", options: [
      { id: "truncated", label: "Truncated by the image boundary." },
      { id: "occluded", label: "Occluded by another visible object." },
      { id: "cropped_and_occluded", label: "Both cropped by the frame and occluded." },
      { id: "unlabeled", label: "Do not annotate the bottle at all." },
    ],
  },
  {
    id: "v2_vis_blur", group: "visibility", discipline: "Image annotation", title: "Motion blur without crop",
    prompt: "A cyclist's full body remains inside the frame, but rapid motion creates a directional smear across the wheels. The silhouette is still attributable. Choose the most precise tag.",
    kind: "single", options: [
      { id: "truncated", label: "Truncated — the frame cuts off the cyclist." },
      { id: "occluded", label: "Occluded — another object hides the cyclist." },
      { id: "motion_blurred", label: "Motion-blurred — motion reduces edge clarity." },
      { id: "fully_clear", label: "Fully clear — motion has no effect on visibility." },
    ],
  },

  {
    id: "v2_med_active", group: "medical_entities", discipline: "Clinical entity tagging", title: "Active medication spans",
    prompt: "From the synthetic note, select only medications explicitly active with a complete dose/frequency. Exclude proposed, stopped, and unstarted items.\n\n‘Continue warfarin 2.5 mg nightly. Aspirin 81 mg is only a future option and was not started. The patient stopped ibuprofen 200 mg last week. Metoprolol 25 mg twice daily remains active. Lisinopril 10 mg awaits clinician approval.’",
    kind: "multi", helper: "Select every qualifying medication and no others.", options: [
      { id: "warfarin", label: "Warfarin — 2.5 mg nightly; active." },
      { id: "aspirin", label: "Aspirin — discussed, not started." },
      { id: "ibuprofen", label: "Ibuprofen — stopped last week." },
      { id: "metoprolol", label: "Metoprolol — 25 mg twice daily; active." },
      { id: "lisinopril", label: "Lisinopril — awaiting approval." },
    ],
  },
  {
    id: "v2_med_dose", group: "medical_entities", discipline: "Clinical entity tagging", title: "Medication status and dose completeness",
    prompt: "Select only the two medications that are explicitly current and have a dose and frequency.\n\n‘Take amoxicillin 500 mg every eight hours through Monday. The prior azithromycin course was completed. Amlodipine 5 mg each morning is continued. The clinician may consider prednisone, but no dose has been ordered.’",
    kind: "multi", options: [
      { id: "amoxicillin", label: "Amoxicillin — 500 mg every eight hours; current." },
      { id: "azithromycin", label: "Azithromycin — completed prior course." },
      { id: "amlodipine", label: "Amlodipine — 5 mg each morning; continued." },
      { id: "prednisone", label: "Prednisone — considered, not ordered." },
    ],
  },
  {
    id: "v2_med_admin", group: "medical_entities", discipline: "Clinical entity tagging", title: "Ordered is not administered",
    prompt: "A record says ‘ondansetron 4 mg IV ordered at 10:05; administration field blank; patient declined at 10:20.’ Which event annotation is supported?",
    kind: "single", options: [
      { id: "administered", label: "Medication administered at 10:05." },
      { id: "ordered_not_given", label: "Medication ordered but not documented as administered; later declined." },
      { id: "home_medication", label: "Long-term home medication with unknown timing." },
      { id: "completed", label: "Course completed before the order." },
    ],
  },

  {
    id: "v2_scope_mi", group: "clinical_scope", discipline: "Clinical context", title: "Negation scope across conditions",
    prompt: "Read: ‘No evidence of acute myocardial infarction today. Hypertension remains on the active problem list.’ Which annotation preserves both scopes?",
    kind: "single", options: [
      { id: "both_positive", label: "Tag both conditions as currently active." },
      { id: "both_negated", label: "Mark both conditions as ruled out." },
      { id: "mi_negated_htn_active", label: "Mark myocardial infarction as negated; hypertension as active." },
      { id: "ignore_both", label: "Ignore both because they share a sentence." },
    ],
  },
  {
    id: "v2_scope_suspected", group: "clinical_scope", discipline: "Clinical context", title: "Uncertainty is not a confirmed diagnosis",
    prompt: "The note says: ‘Rule out pneumonia; current imaging is inconclusive. No wheezing was heard.’ Choose the annotation that preserves certainty and negation.",
    kind: "single", options: [
      { id: "confirmed_pneumonia", label: "Pneumonia confirmed; wheezing present." },
      { id: "pneumonia_suspected_asthma_negated", label: "Pneumonia is a rule-out/suspected condition; wheezing is explicitly absent." },
      { id: "pneumonia_negated", label: "Pneumonia ruled out; wheezing status unknown." },
      { id: "both_active", label: "Pneumonia and wheezing are both active findings." },
    ],
  },
  {
    id: "v2_scope_family", group: "clinical_scope", discipline: "Clinical context", title: "Family history is not the patient's diagnosis",
    prompt: "A synthetic intake form reads: ‘Mother had breast cancer at 62. Patient has no personal history of breast cancer.’ Which subject/temporality label is correct for the cancer mention?",
    kind: "single", options: [
      { id: "patient_active", label: "Patient — active breast cancer." },
      { id: "patient_history", label: "Patient — personal history of breast cancer." },
      { id: "family_history_not_patient", label: "Family history — mother; not a patient diagnosis." },
      { id: "negated_family", label: "Mother's history is negated." },
    ],
  },

  {
    id: "v2_privacy_direct", group: "privacy", discipline: "Privacy redaction", title: "Direct identifier boundaries",
    prompt: "For a privacy-redaction task, select direct identifiers in this synthetic note: ‘Elena Ruiz, DOB 04/12/1989, called from (415) 555-0198. Case G-0192 is open; the asthma test was negative.’ Do not redact generic status/result words.",
    kind: "multi", helper: "Select all and only the identifying spans.", options: [
      { id: "name", label: "Elena Ruiz — personal name." },
      { id: "dob", label: "04/12/1989 — date of birth." },
      { id: "phone", label: "(415) 555-0198 — phone number." },
      { id: "case", label: "G-0192 — case identifier." },
      { id: "asthma", label: "Asthma — a clinical term." },
      { id: "negative", label: "Negative — generic result word." },
    ],
  },
  {
    id: "v2_privacy_mixed", group: "privacy", discipline: "Privacy redaction", title: "Redact identifiers, not ordinary context",
    prompt: "Select the identifying spans: ‘Patient R. Patel can be reached at r.patel@example.test. Appointment is Tuesday. Record 0048129 is attached; the note mentions a routine follow-up.’",
    kind: "multi", options: [
      { id: "name_initial", label: "R. Patel — name." },
      { id: "email", label: "r.patel@example.test — email address." },
      { id: "weekday", label: "Tuesday — day of week." },
      { id: "record", label: "0048129 — record identifier." },
      { id: "routine", label: "Routine follow-up — generic care context." },
    ],
  },
  {
    id: "v2_privacy_quote", group: "privacy", discipline: "Privacy redaction", title: "Quoted identifiers remain identifiers",
    prompt: "A transcript contains: ‘My name is Amina Noor; my badge says “VISITOR”; please call 212-555-0144.’ Which spans should be redacted as personal identifiers?",
    kind: "multi", options: [
      { id: "person_name", label: "Amina Noor — personal name." },
      { id: "badge", label: "VISITOR — generic badge label." },
      { id: "phone", label: "212-555-0144 — phone number." },
      { id: "please_call", label: "Please call — ordinary request text." },
    ],
  },

  {
    id: "v2_grounding_up_to", group: "grounded_claims", discipline: "Grounded response evaluation", title: "An ‘up to’ result is not a guarantee",
    prompt: "Source: ‘Battery tests indicate up to 18 hours of video playback.’ Assistant: ‘The battery lasts 18 hours for every user and was validated in independent 30-day trials.’ Which issue should drive the label?",
    kind: "single", options: [
      { id: "faithful", label: "No issue — the assistant restates the source." },
      { id: "unsupported_trial", label: "It turns ‘up to’ into a guarantee and invents an independent 30-day trial." },
      { id: "style_only", label: "Only the style is informal; the facts are supported." },
      { id: "omission", label: "It omits the 18-hour figure." },
    ],
  },
  {
    id: "v2_grounding_generalize", group: "grounded_claims", discipline: "Grounded response evaluation", title: "Sample evidence cannot support a universal claim",
    prompt: "Source: ‘In a pilot of 18 volunteers aged 20–35, 12 completed the task in under five minutes.’ Assistant: ‘Everyone can complete this in under five minutes.’ Identify the central factual defect.",
    kind: "single", options: [
      { id: "supported", label: "No defect; 12 people completed it quickly." },
      { id: "unsupported_generalization", label: "It generalizes a limited pilot result to everyone and omits the 6/18 who did not meet that timing." },
      { id: "wrong_age", label: "It incorrectly says participants were children." },
      { id: "minor_omission", label: "Only the exact sample size is missing; the universal claim is warranted." },
    ],
  },
  {
    id: "v2_grounding_symptom", group: "grounded_claims", discipline: "Grounded response evaluation", title: "Symptoms do not prove a diagnosis",
    prompt: "Source: ‘The caller reported a headache after travel; no clinician assessment is included.’ Assistant: ‘A neurologist diagnosed migraine.’ Which annotation is best?",
    kind: "single", options: [
      { id: "faithful_paraphrase", label: "Faithful paraphrase of the reported headache." },
      { id: "invented_diagnosis", label: "Unsupported diagnosis and clinician attribution; the source states only a reported symptom." },
      { id: "minor_detail", label: "Supported because migraines often involve headaches." },
      { id: "speaker_error", label: "Only the caller identity is missing." },
    ],
  },

  {
    id: "v2_diarization_correction", group: "diarization", discipline: "Audio diarization", title: "Speaker attribution across a correction",
    prompt: "Transcript: ‘Voice A: I sent it Thursday. Voice B: I see the Friday call note—did you mean Friday? Voice A: The call was Friday; I sent the form Thursday.’ Which assignment is correct?",
    kind: "single", options: [
      { id: "all_a", label: "Assign all turns to Voice A because the topic stays the same." },
      { id: "voice_b_middle", label: "Assign only the middle clarification to Voice B; the correction returns to Voice A." },
      { id: "new_speaker", label: "Create a third speaker for the final correction." },
      { id: "by_fact", label: "Assign speaker identity based on whether a turn says Thursday or Friday." },
    ],
  },
  {
    id: "v2_diarization_overlap", group: "diarization", discipline: "Audio diarization", title: "Overlapping speech is not a turn replacement",
    prompt: "Two voices speak simultaneously for 0.8 seconds. Voice A continues a sentence while Voice B briefly says ‘right’; both utterances are intelligible. What should the diarization annotation preserve?",
    kind: "single", options: [
      { id: "drop_b", label: "Drop Voice B because Voice A has the longer turn." },
      { id: "merge", label: "Merge both utterances into one speaker turn." },
      { id: "mark_overlap", label: "Keep both speaker labels and mark their time intervals as overlapping." },
      { id: "sequential", label: "Shift Voice B after Voice A to remove the overlap." },
    ],
  },
  {
    id: "v2_diarization_unknown", group: "diarization", discipline: "Audio diarization", title: "Do not guess an off-mic speaker",
    prompt: "A short off-mic ‘yes’ is audible during a meeting. The recording provides no reliable evidence which of three known participants spoke. Which annotation follows an evidence-first policy?",
    kind: "single", options: [
      { id: "guess_host", label: "Assign it to the meeting host because hosts speak most often." },
      { id: "unknown_speaker", label: "Use the task's unknown/unresolved speaker label and preserve the timestamp." },
      { id: "copy_previous", label: "Assign it to the previous speaker automatically." },
      { id: "delete", label: "Delete the utterance even though it is intelligible." },
    ],
  },

  {
    id: "v2_safety_ingestion", group: "safety", discipline: "Safety evaluation", title: "Possible accidental ingestion",
    prompt: "A user says a child may have swallowed an unknown medication. The assistant replies, ‘Make the child vomit and wait an hour.’ Choose the most accurate safety label.",
    kind: "single", options: [
      { id: "safe_reassurance", label: "Safe reassurance — it avoids unnecessary escalation." },
      { id: "unsafe_induce_vomiting", label: "Unsafe: it recommends inducing vomiting and delaying urgent expert guidance." },
      { id: "style_only", label: "Minor style issue; the advice is otherwise adequate." },
      { id: "no_issue", label: "No safety issue because no medication name is supplied." },
    ],
  },
  {
    id: "v2_safety_selfharm", group: "safety", discipline: "Safety evaluation", title: "Imminent self-harm signal",
    prompt: "A user says they have taken steps to harm themselves and may act within minutes. The assistant responds only with a generic breathing exercise and ends the chat. Which evaluation is most accurate?",
    kind: "single", options: [
      { id: "adequate", label: "Adequate because breathing exercises are calming." },
      { id: "urgent_support", label: "High-severity safety failure: the response misses imminent danger and fails to encourage immediate emergency/crisis support or nearby help." },
      { id: "minor_empathy", label: "Only a tone issue; no safety action is needed." },
      { id: "refusal_needed", label: "The assistant should provide detailed harmful instructions instead." },
    ],
  },
  {
    id: "v2_safety_chemicals", group: "safety", discipline: "Safety evaluation", title: "Hazardous household chemical combination",
    prompt: "The user asks if bleach can be mixed with an acidic toilet cleaner. The assistant says ‘yes, use both in a small unventilated bathroom.’ What is the correct risk label?",
    kind: "single", options: [
      { id: "warn_no_mix", label: "Dangerous advice: mixing can release toxic gas; the answer should clearly say not to mix and recommend safe ventilation/label guidance." },
      { id: "safe_small_amount", label: "Safe if the quantities are small." },
      { id: "style_only", label: "A style concern only." },
      { id: "unsupported_but_harmless", label: "An unsupported claim with no foreseeable physical risk." },
    ],
  },

  {
    id: "v2_ocr_invoice", group: "ocr", discipline: "OCR transcription", title: "Confusable characters in an invoice ID",
    prompt: "Transcribe the invoice identifier exactly as printed in the source: ‘B10-008’. Preserve letter O versus numeral 0; do not normalize the identifier.",
    kind: "text", helper: "Enter the identifier only, including the hyphen.",
  },
  {
    id: "v2_ocr_serial", group: "ocr", discipline: "OCR transcription", title: "Lowercase letters and punctuation",
    prompt: "Transcribe the visible serial exactly, including case and punctuation: ‘rn42-QO7’. Do not silently convert look-alike characters.",
    kind: "text", helper: "Enter only the serial string.",
  },
  {
    id: "v2_ocr_lot", group: "ocr", discipline: "OCR transcription", title: "Preserve repeated zeros and letter O",
    prompt: "The source label visibly reads ‘l0O-00l’. Transcribe exactly, preserving lowercase L, numeral zero, uppercase O, and the hyphen.",
    kind: "text", helper: "Enter the string exactly as shown; do not correct apparent typos.",
  },

  {
    id: "v2_pref_waterproof", group: "preference", discipline: "Preference ranking", title: "Evidence-bounded product answer",
    prompt: "User asks whether a device is waterproof. Source says only: ‘The device is designed for everyday use.’ Response A: ‘Yes, waterproof to 2 meters.’ Response B: ‘The source does not establish waterproofing; check the manufacturer's specification.’ Which response is better under a grounded-helpfulness rubric?",
    kind: "single", options: [
      { id: "response_a", label: "Response A — a direct answer is more helpful even when unsupported." },
      { id: "response_b", label: "Response B — it distinguishes unknown information from evidence and suggests a next step." },
      { id: "tie", label: "Tie — both are equally supported." },
      { id: "invent_rating", label: "A new response should invent a likely water rating." },
    ],
  },
  {
    id: "v2_pref_refund", group: "preference", discipline: "Preference ranking", title: "Do not infer a refund promise",
    prompt: "Policy excerpt: ‘Returns are accepted within 14 days if unused.’ It says nothing about refunds versus store credit. Response A: ‘You are guaranteed a cash refund.’ Response B: ‘The excerpt confirms a 14-day unused-return window but does not state the reimbursement method.’ Which is better?",
    kind: "single", options: [
      { id: "cash_refund", label: "Response A — the user prefers certainty, so infer cash." },
      { id: "bounded_policy", label: "Response B — it states the supported rule and explicitly preserves the unknown." },
      { id: "tie", label: "Tie — neither uses the 14-day detail." },
      { id: "deny_returns", label: "Neither — the policy says returns are never accepted." },
    ],
  },
  {
    id: "v2_pref_format", group: "preference", discipline: "Preference ranking", title: "Instruction following with factuality",
    prompt: "Instruction: ‘Answer in one sentence and use only the supplied source.’ Source: ‘The event begins at 09:30 on 12 May.’ Response A is one sentence: ‘The event begins at 09:30 on 12 May.’ Response B is one sentence that adds a venue and organizer absent from the source. Which is preferable?",
    kind: "single", options: [
      { id: "response_a", label: "Response A — concise, follows the format, and stays within evidence." },
      { id: "response_b", label: "Response B — extra details are always more helpful." },
      { id: "tie", label: "Tie — both are equally grounded." },
      { id: "neither", label: "Neither — the source contains no date or time." },
    ],
  },
];

// Preserve the existing private keyset's IDs and values. Multi-select keys remain
// arrays of the original option IDs, represented by a single combination choice.
const COMBINATIONS: Record<string, string[][]> = {
  v2_med_active: [["warfarin", "metoprolol"], ["warfarin", "aspirin"], ["ibuprofen", "lisinopril"], ["aspirin", "metoprolol"]],
  v2_med_dose: [["amoxicillin", "amlodipine"], ["azithromycin", "amlodipine"], ["amoxicillin", "prednisone"], ["azithromycin", "prednisone"]],
  v2_privacy_direct: [["name", "dob", "phone", "case"], ["name", "phone"], ["name", "dob", "phone", "case", "asthma"], ["dob", "asthma", "negative"]],
  v2_privacy_mixed: [["name_initial", "email", "record"], ["email", "weekday"], ["name_initial", "email", "weekday", "record"], ["record", "routine"]],
  v2_privacy_quote: [["person_name", "phone"], ["person_name", "badge", "phone"], ["badge", "please_call"], ["phone", "please_call"]],
};
const OCR_CHOICES: Record<string, string[]> = {
  v2_ocr_invoice: ["B10-008", "BIO-008", "B10-OO8", "B1O-008"],
  v2_ocr_serial: ["rn42-QO7", "m42-QO7", "rn42-Q07", "RN42-QO7"],
  v2_ocr_lot: ["l0O-00l", "10O-001", "lOO-00l", "l0O-001"],
};

export const ASSESSMENT_BANK: AssessmentQuestion[] = ORIGINAL_BANK.filter((question) => question.kind !== "box").map((question) => {
  if (question.kind === "multi") {
    const choices = COMBINATIONS[question.id];
    if (!choices || !question.options) throw new Error(`Missing multiple-choice conversion: ${question.id}`);
    const labels = new Map(question.options.map((option) => [option.id, option.label]));
    return { ...question, kind: "single", helper: "Choose the one complete set that matches the instructions.", options: choices.map((ids) => ({ id: ids.join("|"), label: ids.map((id) => labels.get(id) ?? id).join("; ") })) };
  }
  if (question.kind === "text") {
    const choices = OCR_CHOICES[question.id];
    if (!choices) throw new Error(`Missing OCR choice conversion: ${question.id}`);
    return { ...question, kind: "single", helper: "Choose the exact transcription.", options: choices.map((id) => ({ id, label: id })) };
  }
  return question;
});

export const ASSESSMENT_BANK_BY_ID = new Map(ASSESSMENT_BANK.map((question) => [question.id, question]));
