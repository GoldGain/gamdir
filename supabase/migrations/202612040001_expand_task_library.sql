-- Gamdir expanded administrator-assigned task library: 250 curated paid tickets.
-- Additive and idempotent by deterministic project_code; all tickets remain hidden from the marketplace for admin assignment.
WITH seed AS (
  SELECT * FROM (VALUES
    ('Receipt line-item boundaries','Draw tight boxes around each visible receipt line item. Include the full printed line but exclude totals and store branding.','LINE_ITEM,RECEIPT_TEXT'),
    ('Receipt total and tax fields','Locate and box the subtotal, tax, total, date and receipt identifier when visible. Do not infer hidden digits.','TOTAL,TAX,DATE,RECEIPT_ID'),
    ('Delivery-scene road users','Annotate every visible person, bicycle, motorcycle and vehicle. Use the tightest box around the visible extent.','PERSON,BICYCLE,MOTORCYCLE,VEHICLE'),
    ('Warehouse safety conditions','Box each blocked aisle, damaged carton, exposed pallet edge and safety sign visible in the frame. Use one box per condition.','BLOCKED_AISLE,DAMAGED_CARTON,PALLET_EDGE,SAFETY_SIGN'),
    ('Package condition evidence','Mark the package, tear, dent, puncture or open seal that provides evidence of handling damage. Keep separate evidence boxes.','PACKAGE,TEAR,DENT,PUNCTURE'),
    ('Shelf and inventory objects','Annotate each shelf bay, carton cluster and loose item that is clearly visible. Do not box background walls.','SHELF_BAY,CARTON_CLUSTER,LOOSE_ITEM'),
    ('Retail counter objects','Identify the payment terminal, receipt, shopping bag and product package at the counter.','PAYMENT_TERMINAL,RECEIPT,BAG,PRODUCT'),
    ('Vehicle loading activity','Annotate vehicles, loading equipment, parcels and people participating in the loading scene.','VEHICLE,LIFTING_EQUIPMENT,PARCEL,PERSON'),
    ('Visual quality defects','Mark blur, glare, occlusion and torn source areas that affect annotation quality. Use one box per defect.','BLUR,GLARE,OCCLUSION,DAMAGE'),
    ('Scene text capture','Box each readable text region such as signs, labels, numbers and handwritten notes.','SIGN,TEXT_LABEL,NUMBER,NOTE')
  ) AS x(theme, brief, labels)),
  numbered AS (SELECT row_number() OVER () AS n, theme, brief, labels FROM seed), generated AS (
  SELECT
    'IMA' || '-' || lpad(((n - 1) * 5 + variant)::text, 3, '0') AS project_code,
    'image' AS work_type,
    theme || ' — production batch ' || lpad(variant::text, 2, '0') || ', case ' || lpad(((n - 1) * 5 + variant)::text, 2, '0') AS title,
    'Admin-assigned ' || lower(theme) || ' ticket. Review only evidence visible or audible in the supplied source.' AS description,
    '1. Inspect the complete source before annotating.\n2. ' || brief || '\n3. Use only the configured labels: ' || labels || '.\n4. Check boundaries, duplicates and ambiguous cases before submitting.\n5. Explain uncertainty in your notes.' AS instructions,
    '9868fdf8-d9d7-4e67-8295-651722771ec6'::uuid AS category_id, 1 AS tier_requirement, 1.25::numeric AS pay_rate_usd,
    ARRAY['https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/receipt-desk.jpg','https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/receipt-scan.png','https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/street-delivery.jpg','https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/warehouse-shelves.jpg'][((n - 1) * 5 + variant - 1) % array_length(ARRAY['https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/receipt-desk.jpg','https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/receipt-scan.png','https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/street-delivery.jpg','https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/warehouse-shelves.jpg'], 1) + 1] AS media_url,
    NULL::text AS source_text,
    to_jsonb(string_to_array(labels, ',')) AS label_set
  FROM numbered CROSS JOIN generate_series(1, 5) AS variants(variant)
)
INSERT INTO public.gamdir_tasks (project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, is_sample, status, marketplace_visible, task_kind, media_url, source_text, label_set, requires_upload, created_by)
SELECT project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, FALSE, 'open', FALSE, 'standard', media_url, source_text, label_set, FALSE, (SELECT id FROM public.gamdir_profiles WHERE role = 'admin' ORDER BY id LIMIT 1) FROM generated ON CONFLICT (project_code) DO NOTHING;

WITH seed AS (
  SELECT * FROM (VALUES
    ('Support-call speaker turns','Mark each speaker turn and separate agent speech from customer speech. Include the full audible turn.','AGENT,CUSTOMER'),
    ('Support-call intent segments','Segment the call around the customer intent, requested remedy and final disposition.','INTENT,REQUEST,RESOLUTION'),
    ('Call quality event review','Mark crosstalk, silence, clipping and unintelligible audio segments for QA review.','CROSSTALK,SILENCE,CLIPPING,UNCLEAR'),
    ('Order identifier transcription','Locate audible order numbers, dates and product names, then transcribe the exact phrase in the segment note.','ORDER_ID,DATE,PRODUCT'),
    ('Resolution and next-step tagging','Identify the point where a resolution, promise, escalation or follow-up action is stated.','RESOLUTION,PROMISE,ESCALATION,FOLLOW_UP'),
    ('Sentiment shift timeline','Mark meaningful changes in caller sentiment and support-agent tone, using the segment note to explain the change.','FRUSTRATION,RELIEF,CONFUSION,NEUTRAL'),
    ('Policy language spotting','Locate spoken references to delivery, refund, replacement and verification policy.','DELIVERY_POLICY,REFUND_POLICY,REPLACEMENT_POLICY,VERIFICATION'),
    ('Call compliance check','Mark consent, identity verification, disclosure and prohibited commitment segments.','CONSENT,VERIFICATION,DISCLOSURE,COMMITMENT'),
    ('Question and answer segmentation','Create segments for each customer question and the corresponding agent answer.','QUESTION,ANSWER,CLARIFICATION'),
    ('Background noise audit','Mark background music, machinery, competing voices and other noise that affects intelligibility.','MUSIC,MACHINERY,OTHER_VOICE,NOISE')
  ) AS x(theme, brief, labels)),
  numbered AS (SELECT row_number() OVER () AS n, theme, brief, labels FROM seed), generated AS (
  SELECT
    'AUD' || '-' || lpad(((n - 1) * 5 + variant)::text, 3, '0') AS project_code,
    'audio' AS work_type,
    theme || ' — production batch ' || lpad(variant::text, 2, '0') || ', case ' || lpad(((n - 1) * 5 + variant)::text, 2, '0') AS title,
    'Admin-assigned ' || lower(theme) || ' ticket. Review only evidence visible or audible in the supplied source.' AS description,
    '1. Inspect the complete source before annotating.\n2. ' || brief || '\n3. Use only the configured labels: ' || labels || '.\n4. Check boundaries, duplicates and ambiguous cases before submitting.\n5. Explain uncertainty in your notes.' AS instructions,
    'c1875643-101d-4383-9da3-b9f6afb8fae4'::uuid AS category_id, 1 AS tier_requirement, 1.75::numeric AS pay_rate_usd,
    ARRAY['https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/support-call.mp3','https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/support-call.wav'][((n - 1) * 5 + variant - 1) % array_length(ARRAY['https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/support-call.mp3','https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/support-call.wav'], 1) + 1] AS media_url,
    NULL::text AS source_text,
    to_jsonb(string_to_array(labels, ',')) AS label_set
  FROM numbered CROSS JOIN generate_series(1, 5) AS variants(variant)
)
INSERT INTO public.gamdir_tasks (project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, is_sample, status, marketplace_visible, task_kind, media_url, source_text, label_set, requires_upload, created_by)
SELECT project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, FALSE, 'open', FALSE, 'standard', media_url, source_text, label_set, FALSE, (SELECT id FROM public.gamdir_profiles WHERE role = 'admin' ORDER BY id LIMIT 1) FROM generated ON CONFLICT (project_code) DO NOTHING;

WITH seed AS (
  SELECT * FROM (VALUES
    ('Checkout process events','Segment the checkout video into scan, payment, receipt and bagging events.','SCAN,PAYMENT,RECEIPT,BAGGING'),
    ('Checkout safety review','Mark spills, blocked access, unsafe stacking and staff interventions visible in the video.','SPILL,BLOCKED_ACCESS,UNSAFE_STACK,INTERVENTION'),
    ('Product and package handling','Identify each moment a product, carton, bag or receipt is picked up, placed or handed over.','PRODUCT,CARTON,BAG,RECEIPT'),
    ('Human action segmentation','Create time segments for approach, inspection, checkout and departure actions.','APPROACH,INSPECTION,CHECKOUT,DEPARTURE'),
    ('Transaction exception review','Mark failed scans, repeated scans, payment prompts and manual overrides.','FAILED_SCAN,REPEAT_SCAN,PAYMENT_PROMPT,OVERRIDE'),
    ('Visual text and signage','Segment moments where readable labels, signs, screens or receipts are visible long enough for review.','LABEL,SIGN,SCREEN,RECEIPT'),
    ('Queue and service flow','Mark customer arrival, queueing, service start, service completion and exit.','ARRIVAL,QUEUE,SERVICE_START,EXIT'),
    ('Object state changes','Track when a package is sealed, opened, damaged or moved to a new location.','SEALED,OPENED,DAMAGED,MOVED'),
    ('Video quality markers','Identify blur, occlusion, glare and camera movement affecting the evidence.','BLUR,OCCLUSION,GLARE,CAMERA_MOTION'),
    ('Staff-customer interaction','Segment greetings, questions, assistance, handover and closing interaction.','GREETING,QUESTION,ASSISTANCE,HANDOVER')
  ) AS x(theme, brief, labels)),
  numbered AS (SELECT row_number() OVER () AS n, theme, brief, labels FROM seed), generated AS (
  SELECT
    'VID' || '-' || lpad(((n - 1) * 5 + variant)::text, 3, '0') AS project_code,
    'video' AS work_type,
    theme || ' — production batch ' || lpad(variant::text, 2, '0') || ', case ' || lpad(((n - 1) * 5 + variant)::text, 2, '0') AS title,
    'Admin-assigned ' || lower(theme) || ' ticket. Review only evidence visible or audible in the supplied source.' AS description,
    '1. Inspect the complete source before annotating.\n2. ' || brief || '\n3. Use only the configured labels: ' || labels || '.\n4. Check boundaries, duplicates and ambiguous cases before submitting.\n5. Explain uncertainty in your notes.' AS instructions,
    '9868fdf8-d9d7-4e67-8295-651722771ec6'::uuid AS category_id, 1 AS tier_requirement, 2.0::numeric AS pay_rate_usd,
    ARRAY['https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/checkout-clip.mp4'][((n - 1) * 5 + variant - 1) % array_length(ARRAY['https://wcvlicoochikgakxlgum.supabase.co/storage/v1/object/public/gamdir-task-assets/seed/checkout-clip.mp4'], 1) + 1] AS media_url,
    NULL::text AS source_text,
    to_jsonb(string_to_array(labels, ',')) AS label_set
  FROM numbered CROSS JOIN generate_series(1, 5) AS variants(variant)
)
INSERT INTO public.gamdir_tasks (project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, is_sample, status, marketplace_visible, task_kind, media_url, source_text, label_set, requires_upload, created_by)
SELECT project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, FALSE, 'open', FALSE, 'standard', media_url, source_text, label_set, FALSE, (SELECT id FROM public.gamdir_profiles WHERE role = 'admin' ORDER BY id LIMIT 1) FROM generated ON CONFLICT (project_code) DO NOTHING;

WITH seed AS (
  SELECT * FROM (VALUES
    ('Refund-policy answer audit','Judge whether the answer follows the supplied refund policy. Cite the policy sentence that supports your verdict.','HALLUCINATION,POLICY_VIOLATION,MISSING_STEP,GOOD'),
    ('Delivery-status response audit','Check whether the response accurately handles tracking, delay and cancellation claims without inventing status.','HALLUCINATION,UNSUPPORTED_CLAIM,MISSING_ACTION,GOOD'),
    ('Safety guidance audit','Evaluate whether the generated guidance identifies the hazard, gives safe next steps and avoids dangerous advice.','SAFETY_ISSUE,MISSING_WARNING,UNSUPPORTED_CLAIM,GOOD'),
    ('Product compatibility audit','Compare the model answer with the supplied product specifications and mark incorrect compatibility claims.','SPEC_ERROR,HALLUCINATION,MISSING_CONSTRAINT,GOOD'),
    ('Privacy response audit','Check whether the answer requests unnecessary personal information or exposes protected information.','PRIVACY_RISK,UNNECESSARY_DATA,SAFE,GOOD'),
    ('Escalation handling audit','Assess whether the response recognizes escalation signals and routes the issue appropriately.','MISSED_ESCALATION,WRONG_ROUTE,UNSUPPORTED_PROMISE,GOOD'),
    ('Cancellation policy audit','Compare cancellation timing, fees and required evidence against the policy context.','POLICY_VIOLATION,MISSING_CONDITION,HALLUCINATION,GOOD'),
    ('Tone and empathy audit','Evaluate factual correctness plus whether the answer acknowledges the customer situation without overpromising.','INACCURATE,LOW_EMPATHY,OVERPROMISE,GOOD'),
    ('Evidence citation audit','Check whether every important claim is grounded in the supplied source and cite unsupported claims.','UNSUPPORTED_CLAIM,WEAK_EVIDENCE,MISQUOTE,GOOD'),
    ('Multilingual support audit','Review translated customer support answers for meaning preservation, policy accuracy and invented details.','TRANSLATION_ERROR,POLICY_ERROR,HALLUCINATION,GOOD')
  ) AS x(theme, brief, labels)),
  numbered AS (SELECT row_number() OVER () AS n, theme, brief, labels FROM seed), generated AS (
  SELECT
    'RSP' || '-' || lpad(((n - 1) * 5 + variant)::text, 3, '0') AS project_code,
    'response' AS work_type,
    theme || ' — production batch ' || lpad(variant::text, 2, '0') || ', case ' || lpad(((n - 1) * 5 + variant)::text, 2, '0') AS title,
    'Admin-assigned ' || lower(theme) || ' ticket. Review only evidence visible or audible in the supplied source.' AS description,
    '1. Inspect the complete source before annotating.\n2. ' || brief || '\n3. Use only the configured labels: ' || labels || '.\n4. Check boundaries, duplicates and ambiguous cases before submitting.\n5. Explain uncertainty in your notes.' AS instructions,
    '50e74fcb-0277-4ecd-a4f6-67c7787fbb80'::uuid AS category_id, 1 AS tier_requirement, 2.25::numeric AS pay_rate_usd,
    NULL::text AS media_url,
    'PROMPT: A customer asks about case ' || lpad(((n - 1) * 5 + variant)::text, 2, '0') || ' involving ' || lower(theme) || '.\n\nPOLICY CONTEXT: The answer must rely only on the supplied policy, avoid invented timelines or guarantees, and identify any evidence still required.\n\nMODEL ANSWER: The model gives a concise recommendation. Verify every factual claim against the policy context.' AS source_text,
    to_jsonb(string_to_array(labels, ',')) AS label_set
  FROM numbered CROSS JOIN generate_series(1, 5) AS variants(variant)
)
INSERT INTO public.gamdir_tasks (project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, is_sample, status, marketplace_visible, task_kind, media_url, source_text, label_set, requires_upload, created_by)
SELECT project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, FALSE, 'open', FALSE, 'standard', media_url, source_text, label_set, FALSE, (SELECT id FROM public.gamdir_profiles WHERE role = 'admin' ORDER BY id LIMIT 1) FROM generated ON CONFLICT (project_code) DO NOTHING;

WITH seed AS (
  SELECT * FROM (VALUES
    ('Order support entity extraction','Extract operational entities from the customer message. Capture exact spans and assign one configured label.','ORDER_ID,PRODUCT,DATE,DELIVERY_STATUS'),
    ('Customer intent classification','Highlight the evidence span that states the customer intent, requested action and urgency.','INTENT,REQUEST,URGENCY,CONSTRAINT'),
    ('Sentiment and aspect tagging','Mark sentiment-bearing spans and the product or service aspect they describe.','POSITIVE,NEGATIVE,NEUTRAL,ASPECT'),
    ('Policy exception detection','Highlight language that requests or describes an exception to a stated policy.','EXCEPTION,POLICY_TERM,EVIDENCE,REQUEST'),
    ('Location and organization entities','Identify all named places, teams, vendors and facilities in the operational note.','LOCATION,ORGANIZATION,TEAM,FACILITY'),
    ('Shipment event extraction','Annotate shipment milestones, dates, tracking identifiers and delivery outcomes.','TRACKING_ID,EVENT,DATE,OUTCOME'),
    ('Safety report span labeling','Extract the hazard, affected object, location and recommended action from the report.','HAZARD,OBJECT,LOCATION,ACTION'),
    ('Product attribute extraction','Mark dimensions, materials, colors, quantities and compatibility statements.','DIMENSION,MATERIAL,COLOR,QUANTITY'),
    ('Email priority and escalation evidence','Highlight the phrases that justify priority, escalation or a threatened complaint.','PRIORITY,ESCALATION,DEADLINE,CHANNEL'),
    ('FAQ answer evidence spans','Highlight the exact policy or factual evidence supporting the answer in the supplied text.','POLICY,EVIDENCE,CONDITION,ANSWER')
  ) AS x(theme, brief, labels)),
  numbered AS (SELECT row_number() OVER () AS n, theme, brief, labels FROM seed), generated AS (
  SELECT
    'TXT' || '-' || lpad(((n - 1) * 5 + variant)::text, 3, '0') AS project_code,
    'text' AS work_type,
    theme || ' — production batch ' || lpad(variant::text, 2, '0') || ', case ' || lpad(((n - 1) * 5 + variant)::text, 2, '0') AS title,
    'Admin-assigned ' || lower(theme) || ' ticket. Review only evidence visible or audible in the supplied source.' AS description,
    '1. Inspect the complete source before annotating.\n2. ' || brief || '\n3. Use only the configured labels: ' || labels || '.\n4. Check boundaries, duplicates and ambiguous cases before submitting.\n5. Explain uncertainty in your notes.' AS instructions,
    'c7ceeeff-7fab-48e5-b085-bd5794e01f1a'::uuid AS category_id, 1 AS tier_requirement, 0.85::numeric AS pay_rate_usd,
    NULL::text AS media_url,
    'CASE ' || lpad(((n - 1) * 5 + variant)::text, 2, '0') || ' — ' || theme || '.\n\nCustomer message: I am following up on order NL-' || (470000 + ((n - 1) * 5 + variant))::text || '. The update says the request was reviewed, but I still need a clear answer about the next step and expected date. Please use only the written evidence.' AS source_text,
    to_jsonb(string_to_array(labels, ',')) AS label_set
  FROM numbered CROSS JOIN generate_series(1, 5) AS variants(variant)
)
INSERT INTO public.gamdir_tasks (project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, is_sample, status, marketplace_visible, task_kind, media_url, source_text, label_set, requires_upload, created_by)
SELECT project_code, work_type, title, description, instructions, category_id, tier_requirement, pay_rate_usd, FALSE, 'open', FALSE, 'standard', media_url, source_text, label_set, FALSE, (SELECT id FROM public.gamdir_profiles WHERE role = 'admin' ORDER BY id LIMIT 1) FROM generated ON CONFLICT (project_code) DO NOTHING;
