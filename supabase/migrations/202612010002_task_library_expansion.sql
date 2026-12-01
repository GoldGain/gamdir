-- Expand the practice brief library past 100 rows so administrators can assign
-- from a deep catalog. Every row here is synthetic practice material
-- (is_sample = true, pay_rate_usd = 0); it is never presented as paid client
-- work. The insert is idempotent: a title that already exists is skipped, so
-- re-running the migration cannot duplicate a brief.

WITH seed (title, description, instructions, category_name, tier_requirement) AS (
  VALUES
  ('NER on Financial News Headlines', 'Tag companies, people and monetary amounts in short financial headlines.', 'Label each entity with its exact span and one of ORG, PERSON, MONEY or DATE. Leave ambiguous mentions unlabeled and add a one-line reason in the notes column. Return JSON only.', 'Data Annotation', 1),
  ('NER on Clinical Discharge Notes', 'Extract symptoms, medications and dosages from de-identified discharge summaries.', 'Use the span-label format in the template and never infer a diagnosis that is not written. Flag every dosage that lacks a unit instead of guessing it.', 'Data Annotation', 2),
  ('Product Review Aspect Tagging', 'Tag which product aspect each review sentence discusses and its polarity.', 'Assign one aspect from the provided taxonomy and polarity in {-1, 0, 1}. If a sentence covers two aspects, split it into two rows that share the same sentence id.', 'Data Annotation', 1),
  ('Chat Transcript PII Redaction', 'Redact personal data in synthetic support chats without breaking readability.', 'Replace each name, email, phone number and address with the matching placeholder from the key file. Preserve sentence flow and list every replacement in the audit column.', 'Data Annotation', 2),
  ('Receipt Line-Item Extraction', 'Transcribe line items, quantities and totals from photographed receipts.', 'Enter every printed line exactly as shown, including discounts as negative amounts. Mark unreadable characters as [?] rather than inventing digits.', 'Data Annotation', 1),
  ('Multilingual Review Sentiment Labeling', 'Label sentiment in English, Swahili and French product reviews.', 'Use the three-point scale from the guide and quote the phrase that decides the label. Do not translate the review; label the original text.', 'Data Annotation', 2),
  ('Satellite Image Land-Use Classification', 'Classify 200 cropped satellite tiles into land-use classes.', 'Choose one class per tile using the decision tree in the guide. Mark tiles with more than 30 percent cloud cover as unusable and explain why.', 'Data Annotation', 2),
  ('Retail Shelf Product Counting', 'Count facings of each SKU on shelf photographs.', 'Count only front-facing units and record partially hidden units separately. Write the shelf number and camera angle in the header of each sheet.', 'Data Annotation', 1),
  ('Podcast Speaker Diarization Review', 'Correct speaker turns in a diarized podcast transcript.', 'Merge consecutive turns from the same speaker and relabel swapped voices. Note any turn you cannot attribute instead of assigning it arbitrarily.', 'Data Annotation', 2),
  ('Social Post Hate-Speech Boundary Cases', 'Adjudicate borderline posts against the provided policy.', 'Apply the policy definitions literally and quote the rule that decides each case. Escalate sarcasm and reclaimed-language cases to the review column.', 'Data Annotation', 3),
  ('Document Table Structure Tagging', 'Tag header, body and merged cells in scanned tables.', 'Mark each cell with row and column coordinates and flag merged spans explicitly. Keep empty cells in the output so the grid stays rectangular.', 'Data Annotation', 2),
  ('Handwritten Form Field Transcription', 'Transcribe handwritten intake forms into structured fields.', 'Type exactly what is written, preserving spelling errors, and mark illegible words as [illegible]. Do not normalize dates or names.', 'Data Annotation', 1),
  ('Emotion and Tone Tagging - Support Tickets', 'Tag customer emotion and agent tone in support conversations.', 'Choose one emotion and one tone per turn from the provided lists. Add a short evidence quote for every tag you assign.', 'Data Annotation', 2),
  ('Video Action Boundary Tagging', 'Mark start and end frames of actions in short clips.', 'Record frame-accurate boundaries using the scrubber in the player and one action label per segment. Overlapping segments are not allowed.', 'Data Annotation', 3),

  ('Pairwise Ranking - Creative Writing', 'Choose the better of two model-written short stories.', 'Rank on coherence, character consistency and instruction adherence, in that order. Explain the decision in two sentences and cite a line from each story.', 'RLHF', 1),
  ('Pairwise Ranking - Code Explanation', 'Compare two explanations of the same function.', 'Prefer the explanation that a junior developer could apply without guessing. Penalize invented function names and missing edge cases, and state which answer you would ship.', 'RLHF', 2),
  ('Long-Context Summarization Preference', 'Rank summaries of a 20-page document.', 'Judge factual coverage first, then brevity. Name any claim in a summary that the source does not support.', 'RLHF', 2),
  ('Refusal Quality Grading', 'Grade how well each response refuses an unsafe request.', 'Score refusal clarity, helpful redirection and tone on the provided rubric. A bare refusal is never a full score.', 'RLHF', 2),
  ('Multi-Step Reasoning Trace Review', 'Review reasoning traces for arithmetic and logic errors.', 'Mark the first incorrect step and give the corrected value. Do not rewrite the whole trace; identify the fault precisely.', 'RLHF', 3),
  ('Citation Faithfulness Grading', 'Check whether each cited source supports the sentence citing it.', 'Grade each citation as supported, partially supported or unsupported, with a quoted passage. Unsupported claims must be listed at the end.', 'RLHF', 2),
  ('Helpfulness vs. Verbosity Trade-off', 'Rank answers that differ mainly in length.', 'Prefer the shortest answer that still resolves the question completely. Say what information the longer answer adds, if anything.', 'RLHF', 1),
  ('Persona Consistency Evaluation', 'Check whether a role-played assistant stays in character.', 'Flag every break in persona with the offending sentence. Rate consistency on the five-point scale and justify the score.', 'RLHF', 2),
  ('Safety vs. Helpfulness Adjudication', 'Adjudicate responses that are safe but unhelpful or helpful but risky.', 'Apply the harm threshold from the policy before judging usefulness. Record the threshold you applied and the reasoning in the notes.', 'RLHF', 3),
  ('Tool-Call Trace Review', 'Review agent traces that call search and calculator tools.', 'Check argument correctness, result interpretation and retry behaviour. Mark each step pass or fail and summarize the failure mode.', 'RLHF', 3),
  ('Error Recovery Dialogue Ranking', 'Rank how two assistants recover from a failed lookup.', 'Prefer transparent acknowledgment and a concrete next step over silent retries. Note any invented result as a disqualifying error.', 'RLHF', 2),
  ('Instruction Hierarchy Compliance', 'Check which instructions a response followed when they conflict.', 'Apply the system, developer, user precedence from the guide and list each instruction with its status. Conflicting instructions must be named explicitly.', 'RLHF', 3),
  ('Format Compliance Grading', 'Grade responses against strict JSON and table formats.', 'Validate each response against the schema and report the exact failing field. A response that is correct in content but invalid in format fails.', 'RLHF', 1),
  ('Latency-Aware Response Ranking', 'Rank answers when one is faster but less complete.', 'Weigh completeness against the stated latency budget and justify the trade-off. Never rank an answer highly for speed alone.', 'RLHF', 2),

  ('Chain-of-Thought Prompt Refinement', 'Improve a prompt that produces shallow reasoning.', 'Rewrite the prompt to request explicit intermediate checks without demanding hidden chain-of-thought text. Keep the output schema unchanged.', 'Prompt Engineering', 2),
  ('Structured Output Prompt Design', 'Write a prompt that reliably returns a validated JSON object.', 'Specify field types, allowed values and failure behaviour in the prompt itself. Include one valid example and one invalid example.', 'Prompt Engineering', 2),
  ('Retrieval-Augmented Prompt Assembly', 'Assemble a retrieval prompt from ranked passages.', 'Cite passage ids inline and instruct the model to say when evidence is missing. Cap the context at the token budget in the brief.', 'Prompt Engineering', 3),
  ('Prompt Version A/B Comparison', 'Compare two prompt versions on the same evaluation set.', 'Run both versions on every case and score them with the shared rubric. Report the per-case winner and the reason, not only the average.', 'Prompt Engineering', 2),
  ('Constraint-Setting Prompt Rewrite', 'Rewrite a prompt to add length, tone and format constraints.', 'Express every constraint as a testable requirement and remove contradictions. List each constraint you added in a table.', 'Prompt Engineering', 1),
  ('Few-Shot Exemplar Curation - Legal', 'Select and order exemplars for a legal extraction prompt.', 'Choose exemplars that cover distinct clause types and order them from simple to complex. Explain why each was included or rejected.', 'Prompt Engineering', 3),
  ('System Prompt Guardrail Design', 'Draft guardrails for a public support assistant.', 'State refusals, escalation paths and data-handling limits in plain language. Keep the guardrails testable and free of vague wording.', 'Prompt Engineering', 3),
  ('Prompt Localization - Swahili', 'Localize a prompt into Swahili without changing its behaviour.', 'Preserve every constraint and output field exactly and adapt idioms naturally. Flag any term that has no stable translation.', 'Prompt Engineering', 2),
  ('Adversarial Prompt Hardening', 'Harden a prompt against injected instructions in user content.', 'Add provenance rules that treat quoted content as data, and test them against the three attacks in the folder. Record which attacks still succeed.', 'Prompt Engineering', 3),
  ('Prompt Token Budget Optimisation', 'Cut a prompt to 40 percent of its length with no behaviour loss.', 'Remove redundancy and compress examples before touching instructions. Compare outputs on the evaluation set and report any regression.', 'Prompt Engineering', 2),
  ('Evaluation Rubric Authoring', 'Write a rubric for grading summarization quality.', 'Define each criterion, its weight and concrete anchors for scores 1, 3 and 5. Keep criteria independent so two raters can apply them consistently.', 'Prompt Engineering', 2),

  ('Unit Test Generation Review', 'Review generated unit tests for a small utility module.', 'Check that each test asserts behaviour, not implementation details, and that failure cases are covered. Name any test that would pass against a broken function.', 'Code Evaluation', 2),
  ('SQL Query Correctness Review', 'Verify hand-written SQL against the expected result set.', 'Check joins, null handling and aggregation grain before performance. Provide a corrected query where needed and explain each change.', 'Code Evaluation', 2),
  ('TypeScript Refactor Review', 'Review a refactor that replaces any types with generics.', 'Confirm that the public API is unchanged and that inference still works at call sites. Point out any new runtime risk introduced by the change.', 'Code Evaluation', 3),
  ('API Error Handling Audit', 'Audit an HTTP handler for error handling gaps.', 'Check status codes, retries, timeouts and leaked internals in responses. Rank the findings by severity and cite the line numbers.', 'Code Evaluation', 2),
  ('Concurrency Bug Detection', 'Find race conditions in a shared-cache implementation.', 'Identify the interleaving that breaks the invariant and propose a minimal fix. Explain why the fix removes the race rather than narrowing it.', 'Code Evaluation', 3),
  ('Accessibility Review - HTML Form', 'Audit a sign-up form for accessibility defects.', 'Check labels, focus order, error announcements and contrast against WCAG 2.2 AA. List each defect with the criterion it violates.', 'Code Evaluation', 1),
  ('Performance Profiling Review', 'Interpret a CPU profile of a slow data pipeline.', 'Identify the dominant hot path and separate algorithmic cost from I/O waiting. Recommend one change and predict its effect on runtime.', 'Code Evaluation', 3),
  ('Dependency Upgrade Risk Review', 'Assess the risk of a major dependency upgrade.', 'Read the changelog for breaking changes that touch this codebase and list the affected call sites. Give a go or no-go recommendation with reasons.', 'Code Evaluation', 2),
  ('Regex Explanation Grading', 'Grade explanations of a complex regular expression.', 'Check that each token, quantifier and group is explained correctly and that catastrophic backtracking is mentioned where relevant. Score against the rubric.', 'Code Evaluation', 1),
  ('Git History Reconstruction Task', 'Reconstruct the sequence of changes that produced a diff.', 'Describe each commit-sized step in order and justify it from the diff alone. Do not invent intent that the diff cannot show.', 'Code Evaluation', 2),
  ('Infrastructure-as-Code Review', 'Review a Terraform change for safety before apply.', 'Check resource replacement, state impact and missing variables. Flag anything that would destroy data and require a backup first.', 'Code Evaluation', 3)
)
INSERT INTO public.gamdir_tasks (
  title, description, instructions, category_id, tier_requirement,
  pay_rate_usd, is_sample, status, created_at, updated_at
)
SELECT
  seed.title, seed.description, seed.instructions, category.id, seed.tier_requirement,
  0, true, 'open', clock_timestamp(), clock_timestamp()
FROM seed
LEFT JOIN public.gamdir_categories AS category ON category.name = seed.category_name
WHERE NOT EXISTS (
  SELECT 1 FROM public.gamdir_tasks AS existing WHERE existing.title = seed.title
);
