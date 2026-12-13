-- 202612140003_refine_audio_catalogue.sql
-- Aligns the AUDX audio tickets with the public-domain LibriVox narration they
-- actually use. The media assignments from 202612140001 are preserved.
BEGIN;

WITH themes(theme_no, title, focus, label_set, pay_rate) AS (
  VALUES
  (1, 'Narration pronunciation audit', 'Mark names, places and archaic words that the narrator pronounces differently from the expected reading.', '["pronunciation", "stress", "proper-noun", "stumble", "intelligibility"]'::jsonb, 7.50),
  (2, 'Sentence boundary QA', 'Check that every sentence start and end is punctuated correctly in the transcript.', '["sentence-start", "sentence-end", "punctuation", "capitalization", "run-on"]'::jsonb, 7.00),
  (3, 'Narrator and character voice tracking', 'Keep narrator and character voices separate when the reading switches into dialogue.', '["narrator", "character", "dialogue", "overlap", "whisper"]'::jsonb, 7.50),
  (4, 'Chapter topic segmentation', 'Segment the recording into topic blocks and mark chapter recaps and transitions.', '["topic-start", "topic-end", "chapter", "recap", "transition"]'::jsonb, 7.50),
  (5, 'Audio quality and noise review', 'Flag clipping, room tone, plosives, sibilance and dropouts that affect transcription.', '["clipping", "room-tone", "plosive", "sibilance", "dropout"]'::jsonb, 8.00),
  (6, 'Prosody and emphasis labeling', 'Mark stressed words, pauses, pitch rises and passages delivered in a monotone.', '["stress", "emphasis", "pause", "pitch-rise", "monotone"]'::jsonb, 8.00),
  (7, 'Named-entity capture', 'Capture every person, place, date, organisation and title exactly as spoken.', '["person", "place", "date", "organization", "title"]'::jsonb, 8.50),
  (8, 'Filler and false-start cleanup', 'Mark fillers, repetitions, restarts and self-corrections without rewriting the speech.', '["filler", "repetition", "restart", "correction", "long-pause"]'::jsonb, 6.50),
  (9, 'Accent and speaking-rate classification', 'Classify accent, speaking rate, articulation and overall clarity using the supplied categories.', '["accent", "speaking-rate", "articulation", "volume", "clarity"]'::jsonb, 6.50),
  (10, 'Transcript alignment verification', 'Check that the supplied transcript aligns to the audio and flag drift, omissions and insertions.', '["aligned", "drift", "omission", "insertion", "uncertain"]'::jsonb, 8.00)
), variants AS (
  SELECT generate_series(1, 3) AS variant
), seed AS (
  SELECT
    'AUDX-' || lpad((((themes.theme_no - 1) * 3) + variants.variant)::text, 3, '0') AS project_code,
    themes.title || ' - field sample ' || chr(64 + variants.variant) AS title,
    'A public-domain LibriVox spoken-word recording used for ' || lower(themes.title) || '. ' || themes.focus AS description,
    '1. Listen to the full recording once, then read the brief for ' || lower(themes.title) || '.' || chr(10) ||
    '2. ' || themes.focus || chr(10) ||
    '3. Transcribe the speech verbatim and preserve names, numbers and units exactly as spoken.' || chr(10) ||
    '4. Apply every label in the configured set and mark uncertain segments instead of guessing.' || chr(10) ||
    '5. Write a short QA note describing the main challenge in this recording.' AS instructions,
    themes.label_set,
    themes.pay_rate,
    themes.title AS theme,
    chr(64 + variants.variant) AS variant
  FROM themes
  CROSS JOIN variants
)
UPDATE public.gamdir_tasks AS task
   SET title = seed.title,
       description = seed.description,
       instructions = seed.instructions,
       label_set = seed.label_set,
       pay_rate_usd = seed.pay_rate,
       asset_metadata = coalesce(task.asset_metadata, '{}'::jsonb)
         || jsonb_build_object('theme', seed.theme, 'variant', seed.variant),
       updated_at = now()
  FROM seed
 WHERE task.project_code = seed.project_code
   AND task.work_type = 'audio';

COMMIT;
