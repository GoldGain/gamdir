-- Generate exactly 1,024 distinct, unpaid practice templates from 32 rubric tasks
-- crossed with 32 fictional data scenarios. They stay archived and hidden until an
-- admin deliberately activates or publishes them; no paid work is fabricated.
WITH archetypes (ordinal, label, guidance) AS (
  VALUES
    (1, 'Boundary Labeling', 'Mark exact start and end spans without inferring omitted content'),
    (2, 'Quality Review', 'Compare each record with the written rubric and cite decisive evidence'),
    (3, 'Consistency Audit', 'Check repeated labels for agreement and list every mismatch'),
    (4, 'Entity Tagging', 'Identify only entities explicitly supported by the supplied content'),
    (5, 'Intent Classification', 'Select the best-supported intent and cite the decisive phrase'),
    (6, 'Sentiment Classification', 'Classify expressed sentiment without inferring unstated emotion'),
    (7, 'Topic Classification', 'Choose the most specific topic supported by the supplied content'),
    (8, 'Safety Categorization', 'Apply the stated safety categories and explain borderline cases'),
    (9, 'Instruction Following', 'Check the response against each explicit instruction in order'),
    (10, 'Rubric Calibration', 'Score the example against each anchor and state the selected anchor'),
    (11, 'Summarization Review', 'Check that the summary preserves key facts and avoids additions'),
    (12, 'Response Ranking', 'Rank candidate responses by the given criteria and cite evidence'),
    (13, 'Groundedness Audit', 'Match each material claim to evidence in the provided source'),
    (14, 'Hallucination Detection', 'Flag claims that are unsupported or contradicted by the source'),
    (15, 'Speech Turn Labeling', 'Separate speech turns at the boundaries indicated by the rubric'),
    (16, 'Speaker Attribution', 'Assign speaker labels only where the audio notes support them'),
    (17, 'Timestamp Alignment', 'Align each marked segment to the supplied timestamp sequence'),
    (18, 'Audio Event Tagging', 'Label audible events without guessing their source or context'),
    (19, 'Image Attribute Labeling', 'Describe visible attributes and avoid assumptions beyond the image'),
    (20, 'OCR Validation', 'Compare extracted text with the visible characters and flag uncertainty'),
    (21, 'Table Extraction Review', 'Check each extracted cell against the supplied illustrative table'),
    (22, 'Data Normalization', 'Normalize values using only the stated schema and conventions'),
    (23, 'Duplicate Detection', 'Identify exact and likely duplicates and explain the matching fields'),
    (24, 'PII Redaction Audit', 'Locate personal data and apply the supplied redaction rules'),
    (25, 'Policy Compliance Review', 'Evaluate the example against the provided policy clauses'),
    (26, 'Translation Quality Review', 'Compare meaning and tone while noting ambiguous source wording'),
    (27, 'Code Explanation Review', 'Check the explanation against the example code and its behavior'),
    (28, 'Search Relevance Evaluation', 'Judge relevance to the query using the supplied result evidence'),
    (29, 'Prompt Robustness Check', 'Check whether the example follows constraints under varied wording'),
    (30, 'Accessibility Description Review', 'Check that the description is concise, accurate and accessible'),
    (31, 'Structured Output Validation', 'Validate each field against the requested schema and allowed values'),
    (32, 'Evidence Citation Review', 'Check that every conclusion cites the supplied supporting evidence')
), scenarios (ordinal, label, category_name) AS (
  VALUES
    (1, 'short product feedback', 'Audio & Voice Annotation'),
    (2, 'synthetic support dialogue', 'Code Evaluation'),
    (3, 'sample news paragraph', 'Data Annotation'),
    (4, 'mock financial summary', 'Image Annotation'),
    (5, 'example code snippet', 'Prompt Engineering'),
    (6, 'fictional help-center answer', 'RLHF'),
    (7, 'practice caption set', 'Text Annotation & NLP'),
    (8, 'illustrative table rows', 'Audio & Voice Annotation'),
    (9, 'toy address records', 'Code Evaluation'),
    (10, 'synthetic audio transcript', 'Data Annotation'),
    (11, 'sample meeting turns', 'Image Annotation'),
    (12, 'mock instruction set', 'Prompt Engineering'),
    (13, 'example model responses', 'RLHF'),
    (14, 'fictional image descriptions', 'Text Annotation & NLP'),
    (15, 'practice search excerpts', 'Audio & Voice Annotation'),
    (16, 'toy survey answers', 'Code Evaluation'),
    (17, 'synthetic clinical phrases', 'Data Annotation'),
    (18, 'mock product listings', 'Image Annotation'),
    (19, 'sample safety cases', 'Prompt Engineering'),
    (20, 'illustrative document fields', 'RLHF'),
    (21, 'practice prompt variants', 'Text Annotation & NLP'),
    (22, 'fictional user questions', 'Audio & Voice Annotation'),
    (23, 'synthetic accessibility notes', 'Code Evaluation'),
    (24, 'mock inventory rows', 'Data Annotation'),
    (25, 'example policy statements', 'Image Annotation'),
    (26, 'sample review sentences', 'Prompt Engineering'),
    (27, 'toy timestamp sequences', 'RLHF'),
    (28, 'illustrative error reports', 'Text Annotation & NLP'),
    (29, 'practice language fragments', 'Audio & Voice Annotation'),
    (30, 'fictional shipping events', 'Code Evaluation'),
    (31, 'synthetic game dialogue', 'Data Annotation'),
    (32, 'mock metadata records', 'Image Annotation')
), seed AS (
  SELECT row_number() OVER (ORDER BY archetype.ordinal, scenario.ordinal)::integer AS sequence,
         archetype.label AS archetype_label,
         archetype.guidance,
         scenario.label AS scenario_label,
         scenario.category_name,
         ((archetype.ordinal + scenario.ordinal - 2) % 3) + 1 AS tier_requirement
    FROM archetypes AS archetype
    CROSS JOIN scenarios AS scenario
)
INSERT INTO public.gamdir_tasks (
  title, description, instructions, category_id, tier_requirement,
  pay_rate_usd, is_sample, status, marketplace_visible, task_kind, created_at, updated_at
)
SELECT 'Practice Template ' || lpad(seed.sequence::text, 4, '0') || ': ' || seed.archetype_label || ' — ' || seed.scenario_label,
       'Practice template for ' || lower(seed.archetype_label) || ' using ' || seed.scenario_label || '. No source asset or paid work is attached.',
       'Practice template only. No source asset or paid work is attached. ' || seed.guidance || ' for ' || seed.scenario_label || '. Use only the evidence in this fictional template, follow the stated rubric, return the requested labels with a concise evidence note, and flag ambiguity instead of inventing facts.',
       category.id, seed.tier_requirement, 0, true, 'archived', false, 'standard', clock_timestamp(), clock_timestamp()
  FROM seed
  LEFT JOIN public.gamdir_categories AS category ON category.name = seed.category_name
 WHERE NOT EXISTS (
   SELECT 1 FROM public.gamdir_tasks AS existing
    WHERE existing.title = 'Practice Template ' || lpad(seed.sequence::text, 4, '0') || ': ' || seed.archetype_label || ' — ' || seed.scenario_label
 );
