-- 202612140001_distinct_task_media.sql
-- Gives every video and audio task its own public media asset and seeds a
-- 30-task audio catalogue. No user data, submissions or assignments are
-- deleted by this migration.
BEGIN;

-- Replace literal backslash-n sequences that leaked into stored copy with
-- real newlines so the UI can render paragraphs and lists.
UPDATE public.gamdir_tasks
   SET instructions = replace(replace(replace(instructions, (chr(92) || 'r' || chr(92) || 'n'), chr(10)), (chr(92) || 'n'), chr(10)), (chr(92) || 't'), chr(9)),
       description = replace(replace(replace(description, (chr(92) || 'r' || chr(92) || 'n'), chr(10)), (chr(92) || 'n'), chr(10)), (chr(92) || 't'), chr(9)),
       source_text = replace(replace(replace(source_text, (chr(92) || 'r' || chr(92) || 'n'), chr(10)), (chr(92) || 'n'), chr(10)), (chr(92) || 't'), chr(9)),
       updated_at = now()
 WHERE position(chr(92) || 'n' in instructions) > 0
    OR position(chr(92) || 'n' in description) > 0
    OR position(chr(92) || 'n' in source_text) > 0
    OR position(chr(92) || 'r' in instructions) > 0
    OR position(chr(92) || 'r' in description) > 0;

-- 70 video tasks, 70 distinct Mixkit 720p clips.
WITH ranked AS (
  SELECT id, row_number() OVER (ORDER BY project_code, id) AS rn
    FROM public.gamdir_tasks
   WHERE work_type = 'video'
), urls AS (
  SELECT * FROM (VALUES
  (1, 'https://assets.mixkit.co/videos/242/242-720.mp4'),
  (2, 'https://assets.mixkit.co/videos/241/241-720.mp4'),
  (3, 'https://assets.mixkit.co/videos/151/151-720.mp4'),
  (4, 'https://assets.mixkit.co/videos/1173/1173-720.mp4'),
  (5, 'https://assets.mixkit.co/videos/513/513-720.mp4'),
  (6, 'https://assets.mixkit.co/videos/144/144-720.mp4'),
  (7, 'https://assets.mixkit.co/videos/372/372-720.mp4'),
  (8, 'https://assets.mixkit.co/videos/308/308-720.mp4'),
  (9, 'https://assets.mixkit.co/videos/221/221-720.mp4'),
  (10, 'https://assets.mixkit.co/videos/231/231-720.mp4'),
  (11, 'https://assets.mixkit.co/videos/11/11-720.mp4'),
  (12, 'https://assets.mixkit.co/videos/1186/1186-720.mp4'),
  (13, 'https://assets.mixkit.co/videos/914/914-720.mp4'),
  (14, 'https://assets.mixkit.co/videos/1197/1197-720.mp4'),
  (15, 'https://assets.mixkit.co/videos/993/993-720.mp4'),
  (16, 'https://assets.mixkit.co/videos/1494/1494-720.mp4'),
  (17, 'https://assets.mixkit.co/videos/1539/1539-720.mp4'),
  (18, 'https://assets.mixkit.co/videos/1466/1466-720.mp4'),
  (19, 'https://assets.mixkit.co/videos/1780/1780-720.mp4'),
  (20, 'https://assets.mixkit.co/videos/2213/2213-720.mp4'),
  (21, 'https://assets.mixkit.co/videos/1552/1552-720.mp4'),
  (22, 'https://assets.mixkit.co/videos/1548/1548-720.mp4'),
  (23, 'https://assets.mixkit.co/videos/1489/1489-720.mp4'),
  (24, 'https://assets.mixkit.co/videos/1564/1564-720.mp4'),
  (25, 'https://assets.mixkit.co/videos/3653/3653-720.mp4'),
  (26, 'https://assets.mixkit.co/videos/1467/1467-720.mp4'),
  (27, 'https://assets.mixkit.co/videos/1473/1473-720.mp4'),
  (28, 'https://assets.mixkit.co/videos/1606/1606-720.mp4'),
  (29, 'https://assets.mixkit.co/videos/1610/1610-720.mp4'),
  (30, 'https://assets.mixkit.co/videos/1781/1781-720.mp4'),
  (31, 'https://assets.mixkit.co/videos/3469/3469-720.mp4'),
  (32, 'https://assets.mixkit.co/videos/3428/3428-720.mp4'),
  (33, 'https://assets.mixkit.co/videos/4231/4231-720.mp4'),
  (34, 'https://assets.mixkit.co/videos/4308/4308-720.mp4'),
  (35, 'https://assets.mixkit.co/videos/3806/3806-720.mp4'),
  (36, 'https://assets.mixkit.co/videos/4000/4000-720.mp4'),
  (37, 'https://assets.mixkit.co/videos/4067/4067-720.mp4'),
  (38, 'https://assets.mixkit.co/videos/4401/4401-720.mp4'),
  (39, 'https://assets.mixkit.co/videos/4332/4332-720.mp4'),
  (40, 'https://assets.mixkit.co/videos/4075/4075-720.mp4'),
  (41, 'https://assets.mixkit.co/videos/4065/4065-720.mp4'),
  (42, 'https://assets.mixkit.co/videos/4285/4285-720.mp4'),
  (43, 'https://assets.mixkit.co/videos/4154/4154-720.mp4'),
  (44, 'https://assets.mixkit.co/videos/4157/4157-720.mp4'),
  (45, 'https://assets.mixkit.co/videos/4331/4331-720.mp4'),
  (46, 'https://assets.mixkit.co/videos/4333/4333-720.mp4'),
  (47, 'https://assets.mixkit.co/videos/4642/4642-720.mp4'),
  (48, 'https://assets.mixkit.co/videos/4519/4519-720.mp4'),
  (49, 'https://assets.mixkit.co/videos/4442/4442-720.mp4'),
  (50, 'https://assets.mixkit.co/videos/4645/4645-720.mp4'),
  (51, 'https://assets.mixkit.co/videos/4530/4530-720.mp4'),
  (52, 'https://assets.mixkit.co/videos/4451/4451-720.mp4'),
  (53, 'https://assets.mixkit.co/videos/4672/4672-720.mp4'),
  (54, 'https://assets.mixkit.co/videos/4678/4678-720.mp4'),
  (55, 'https://assets.mixkit.co/videos/4547/4547-720.mp4'),
  (56, 'https://assets.mixkit.co/videos/4629/4629-720.mp4'),
  (57, 'https://assets.mixkit.co/videos/4633/4633-720.mp4'),
  (58, 'https://assets.mixkit.co/videos/4646/4646-720.mp4'),
  (59, 'https://assets.mixkit.co/videos/4649/4649-720.mp4'),
  (60, 'https://assets.mixkit.co/videos/4681/4681-720.mp4'),
  (61, 'https://assets.mixkit.co/videos/4669/4669-720.mp4'),
  (62, 'https://assets.mixkit.co/videos/4860/4860-720.mp4'),
  (63, 'https://assets.mixkit.co/videos/4682/4682-720.mp4'),
  (64, 'https://assets.mixkit.co/videos/4919/4919-720.mp4'),
  (65, 'https://assets.mixkit.co/videos/4800/4800-720.mp4'),
  (66, 'https://assets.mixkit.co/videos/4855/4855-720.mp4'),
  (67, 'https://assets.mixkit.co/videos/4982/4982-720.mp4'),
  (68, 'https://assets.mixkit.co/videos/4840/4840-720.mp4'),
  (69, 'https://assets.mixkit.co/videos/4801/4801-720.mp4'),
  (70, 'https://assets.mixkit.co/videos/4809/4809-720.mp4')
  ) AS asset(rn, url)
)
UPDATE public.gamdir_tasks AS task
   SET media_url = urls.url,
       asset_metadata = coalesce(task.asset_metadata, '{}'::jsonb)
         || jsonb_build_object('source_kind', 'public_media_url', 'source', 'Mixkit', 'media_index', urls.rn),
       updated_at = now()
  FROM ranked
  JOIN urls ON urls.rn = ((ranked.rn - 1) % 70) + 1
 WHERE task.id = ranked.id;

-- Any pre-existing audio task gets a distinct clip as well.
WITH ranked AS (
  SELECT id, row_number() OVER (ORDER BY project_code, id) AS rn
    FROM public.gamdir_tasks
   WHERE work_type = 'audio'
     AND project_code NOT LIKE 'AUDX-%'
), urls AS (
  SELECT * FROM (VALUES
  (1, 'https://assets.mixkit.co/videos/242/242-720.mp4'),
  (2, 'https://assets.mixkit.co/videos/241/241-720.mp4'),
  (3, 'https://assets.mixkit.co/videos/151/151-720.mp4'),
  (4, 'https://assets.mixkit.co/videos/1173/1173-720.mp4'),
  (5, 'https://assets.mixkit.co/videos/513/513-720.mp4'),
  (6, 'https://assets.mixkit.co/videos/144/144-720.mp4'),
  (7, 'https://assets.mixkit.co/videos/372/372-720.mp4'),
  (8, 'https://assets.mixkit.co/videos/308/308-720.mp4'),
  (9, 'https://assets.mixkit.co/videos/221/221-720.mp4'),
  (10, 'https://assets.mixkit.co/videos/231/231-720.mp4'),
  (11, 'https://assets.mixkit.co/videos/11/11-720.mp4'),
  (12, 'https://assets.mixkit.co/videos/1186/1186-720.mp4'),
  (13, 'https://assets.mixkit.co/videos/914/914-720.mp4'),
  (14, 'https://assets.mixkit.co/videos/1197/1197-720.mp4'),
  (15, 'https://assets.mixkit.co/videos/993/993-720.mp4'),
  (16, 'https://assets.mixkit.co/videos/1494/1494-720.mp4'),
  (17, 'https://assets.mixkit.co/videos/1539/1539-720.mp4'),
  (18, 'https://assets.mixkit.co/videos/1466/1466-720.mp4'),
  (19, 'https://assets.mixkit.co/videos/1780/1780-720.mp4'),
  (20, 'https://assets.mixkit.co/videos/2213/2213-720.mp4'),
  (21, 'https://assets.mixkit.co/videos/1552/1552-720.mp4'),
  (22, 'https://assets.mixkit.co/videos/1548/1548-720.mp4'),
  (23, 'https://assets.mixkit.co/videos/1489/1489-720.mp4'),
  (24, 'https://assets.mixkit.co/videos/1564/1564-720.mp4'),
  (25, 'https://assets.mixkit.co/videos/3653/3653-720.mp4'),
  (26, 'https://assets.mixkit.co/videos/1467/1467-720.mp4'),
  (27, 'https://assets.mixkit.co/videos/1473/1473-720.mp4'),
  (28, 'https://assets.mixkit.co/videos/1606/1606-720.mp4'),
  (29, 'https://assets.mixkit.co/videos/1610/1610-720.mp4'),
  (30, 'https://assets.mixkit.co/videos/1781/1781-720.mp4'),
  (31, 'https://assets.mixkit.co/videos/3469/3469-720.mp4'),
  (32, 'https://assets.mixkit.co/videos/3428/3428-720.mp4'),
  (33, 'https://assets.mixkit.co/videos/4231/4231-720.mp4'),
  (34, 'https://assets.mixkit.co/videos/4308/4308-720.mp4'),
  (35, 'https://assets.mixkit.co/videos/3806/3806-720.mp4'),
  (36, 'https://assets.mixkit.co/videos/4000/4000-720.mp4'),
  (37, 'https://assets.mixkit.co/videos/4067/4067-720.mp4'),
  (38, 'https://assets.mixkit.co/videos/4401/4401-720.mp4'),
  (39, 'https://assets.mixkit.co/videos/4332/4332-720.mp4'),
  (40, 'https://assets.mixkit.co/videos/4075/4075-720.mp4'),
  (41, 'https://assets.mixkit.co/videos/4065/4065-720.mp4'),
  (42, 'https://assets.mixkit.co/videos/4285/4285-720.mp4'),
  (43, 'https://assets.mixkit.co/videos/4154/4154-720.mp4'),
  (44, 'https://assets.mixkit.co/videos/4157/4157-720.mp4'),
  (45, 'https://assets.mixkit.co/videos/4331/4331-720.mp4'),
  (46, 'https://assets.mixkit.co/videos/4333/4333-720.mp4'),
  (47, 'https://assets.mixkit.co/videos/4642/4642-720.mp4'),
  (48, 'https://assets.mixkit.co/videos/4519/4519-720.mp4'),
  (49, 'https://assets.mixkit.co/videos/4442/4442-720.mp4'),
  (50, 'https://assets.mixkit.co/videos/4645/4645-720.mp4'),
  (51, 'https://assets.mixkit.co/videos/4530/4530-720.mp4'),
  (52, 'https://assets.mixkit.co/videos/4451/4451-720.mp4'),
  (53, 'https://assets.mixkit.co/videos/4672/4672-720.mp4'),
  (54, 'https://assets.mixkit.co/videos/4678/4678-720.mp4'),
  (55, 'https://assets.mixkit.co/videos/4547/4547-720.mp4'),
  (56, 'https://assets.mixkit.co/videos/4629/4629-720.mp4'),
  (57, 'https://assets.mixkit.co/videos/4633/4633-720.mp4'),
  (58, 'https://assets.mixkit.co/videos/4646/4646-720.mp4'),
  (59, 'https://assets.mixkit.co/videos/4649/4649-720.mp4'),
  (60, 'https://assets.mixkit.co/videos/4681/4681-720.mp4'),
  (61, 'https://assets.mixkit.co/videos/4669/4669-720.mp4'),
  (62, 'https://assets.mixkit.co/videos/4860/4860-720.mp4'),
  (63, 'https://assets.mixkit.co/videos/4682/4682-720.mp4'),
  (64, 'https://assets.mixkit.co/videos/4919/4919-720.mp4'),
  (65, 'https://assets.mixkit.co/videos/4800/4800-720.mp4'),
  (66, 'https://assets.mixkit.co/videos/4855/4855-720.mp4'),
  (67, 'https://assets.mixkit.co/videos/4982/4982-720.mp4'),
  (68, 'https://assets.mixkit.co/videos/4840/4840-720.mp4'),
  (69, 'https://assets.mixkit.co/videos/4801/4801-720.mp4'),
  (70, 'https://assets.mixkit.co/videos/4809/4809-720.mp4')
  ) AS asset(rn, url)
)
UPDATE public.gamdir_tasks AS task
   SET media_url = urls.url,
       asset_metadata = coalesce(task.asset_metadata, '{}'::jsonb)
         || jsonb_build_object('source_kind', 'public_media_url', 'source', 'Mixkit', 'media_index', urls.rn),
       updated_at = now()
  FROM ranked
  JOIN urls ON urls.rn = ((ranked.rn - 1) % 70) + 1
 WHERE task.id = ranked.id;

-- 30 audio annotation tasks, each with a unique public-domain LibriVox recording.
WITH themes(theme_no, title, focus, label_set, pay_rate) AS (
  VALUES
  (1, 'Call-centre intent capture', 'Tag the caller''s primary intent, emotion and any background noise.', '["intent", "emotion", "speaker", "noise", "silence"]'::jsonb, 7.00),
  (2, 'Medical dictation quality review', 'Check medication names, dosage units and anatomical terms for accuracy.', '["medication", "dosage", "anatomy", "uncertain", "self-correction"]'::jsonb, 9.00),
  (3, 'Podcast speaker diarization', 'Keep speaker IDs separate when voices overlap and laughter interrupts a sentence.', '["speaker-a", "speaker-b", "overlap", "laughter", "off-mic"]'::jsonb, 6.50),
  (4, 'Audiobook pronunciation audit', 'Mark names, places and archaic words that the narrator mispronounces.', '["pronunciation", "stress", "proper-noun", "stumble", "intelligibility"]'::jsonb, 7.50),
  (5, 'Customer support sentiment tracking', 'Track sentiment turn by turn and quote the phrase where the customer''s tone changes.', '["positive", "neutral", "frustrated", "sarcasm", "resolution"]'::jsonb, 7.00),
  (6, 'Emergency dispatch clarity check', 'Preserve addresses, unit numbers and times when sirens or radio static mask the audio.', '["address", "unit-number", "masked", "repeat", "urgency"]'::jsonb, 8.50),
  (7, 'Classroom lecture segmentation', 'Segment the lecture into topic blocks and mark every student question.', '["lecturer", "student", "topic-boundary", "definition", "off-mic"]'::jsonb, 7.50),
  (8, 'Earnings-call number verification', 'Verify revenue, margin and guidance figures, including executive self-corrections.', '["revenue", "margin", "guidance", "self-correction", "analyst"]'::jsonb, 8.00),
  (9, 'Voice-assistant wake-word review', 'Label wake-word present, absent or partial and describe the dominant noise source.', '["wake-word", "false-accept", "false-reject", "noise", "clipped"]'::jsonb, 6.50),
  (10, 'Field interview transcription', 'Mark wind bursts, traffic passes and unintelligible phrases without guessing.', '["interviewer", "subject", "wind", "traffic", "unintelligible"]'::jsonb, 7.00)
), variants AS (
  SELECT generate_series(1, 3) AS variant
), audio_urls AS (
  SELECT ARRAY[
    'https://archive.org/download/wildnaturewonbykindness_1609_librivox/wildnaturewonbykindness_01_brightwen.mp3',
    'https://archive.org/download/henrydthoreau_1609_librivox/henrydthoreau_00_sanborn_64kb.mp3',
    'https://archive.org/download/household_puzzles_1402_librivox/householdpuzzles_05_pansy_64kb.mp3',
    'https://archive.org/download/poems_american_history_expansion_1707_librivox/poems_periodofexpansion_12_various_64kb.mp3',
    'https://archive.org/download/skiddoo_lb_2208_librivox/skiddoo_03_mchugh_64kb.mp3',
    'https://archive.org/download/pauljones_1706_librivox/pauljones_4_dumas_64kb.mp3',
    'https://archive.org/download/anthology_magazine_verse_2102_librivox/anthologyverse1913_47_braithwaite_128kb.mp3',
    'https://archive.org/download/short_story_056_1307_librivox/shortstory056_20_christmasafternoon_rr_64kb.mp3',
    'https://archive.org/download/poems_of_purpose_1411_librivox/poemsofpurpose_05_wilcox_128kb.mp3',
    'https://archive.org/download/tacitus_histories_0905_librivox1/histories_22_tacitus_cb_64kb.mp3',
    'https://archive.org/download/skylark_three_1103_librivox/skylarkthree_00_smith_64kb.mp3',
    'https://archive.org/download/once_a_week_ver2_2110_librivox/onceaweekver2_04_milne_64kb.mp3',
    'https://archive.org/download/hindenburginvestigation_1704_librivox/hindenburg_00_us_64kb.mp3',
    'https://archive.org/download/history_literature_early_church_2310_librivox/historyliteratureearlychurch_02_orr_64kb.mp3',
    'https://archive.org/download/heroineseverychildshouldknow_1410_librivox/heroineseverychildshouldknow_00_mabie_64kb.mp3',
    'https://archive.org/download/selectedarticleschildlabor_2611_librivox/selectedarticlesonchildlabor_01_bullock_64kb.mp3',
    'https://archive.org/download/history_of_england_hume_1f_1404_librivox/historyenglandvolume1f_36_hume_64kb.mp3',
    'https://archive.org/download/omar_resung_1205_librivox/omarresung_6_blanden_64kb.mp3',
    'https://archive.org/download/storiesofbirds_1505_librivox/storiesofbirds_39_mulets_128kb.mp3',
    'https://archive.org/download/he_1005_librivox/he_15_lang.mp3',
    'https://archive.org/download/spirit_border_lw_librivox/spiritoftheborder_00_grey_64kb.mp3',
    'https://archive.org/download/spring_rossetti_1204_librivox/spring_rossetti_um.mp3',
    'https://archive.org/download/imperialismandworldpoliticspart4of4_2510_librivox/imperialismandworldpoliticspart4of4_04_moon_64kb.mp3',
    'https://archive.org/download/tanka_2209_librivox/tankainexile_01_jun_128kb.mp3',
    'https://archive.org/download/grandther_baldwins_thanksgiving_1602_librivox/ballads_14_alger._128kb.mp3',
    'https://archive.org/download/andreas_vesalius_2010_librivox/andreasvesaliusreformer_09_ball_64kb.mp3',
    'https://archive.org/download/illustrationspoliticaleconomy_vol1_2207_librivox/illustrationspoliticaleconomyvol1_01_martineau.mp3',
    'https://archive.org/download/smalcald_articles_jl_librivox/smalcaldarticles_0_luther_64kb.mp3',
    'https://archive.org/download/harriot_stuart_2007_librivox/lifeofharriotstuart_01_lennox.mp3',
    'https://archive.org/download/stella_fregelius_1802_librivox/stellafregelius_00_haggard.mp3'
  ]::text[] AS urls
)
INSERT INTO public.gamdir_tasks (
  category_id, title, description, instructions, pay_rate_usd, is_sample, status,
  marketplace_visible, work_type, media_url, label_set, annotation_tool,
  device_requirement, difficulty, tier_requirement, project_code, asset_metadata
)
SELECT
  'c1875643-101d-4383-9da3-b9f6afb8fae4'::uuid,
  themes.title || ' - field sample ' || chr(64 + variants.variant),
  'A public-domain LibriVox recording selected for ' || lower(themes.title) || '. ' || themes.focus,
  '1. Listen to the full recording once, then read the brief for ' || lower(themes.title) || '.' || chr(10) ||
  '2. ' || themes.focus || chr(10) ||
  '3. Transcribe the speech verbatim and preserve names, numbers and units exactly as spoken.' || chr(10) ||
  '4. Apply every label in the configured set and mark uncertain segments instead of guessing.' || chr(10) ||
  '5. Write a short QA note describing the main challenge in this recording.',
  themes.pay_rate,
  false,
  'open',
  true,
  'audio',
  audio_urls.urls[((themes.theme_no - 1) * 3) + variants.variant],
  themes.label_set,
  'text',
  'desktop',
  2,
  1,
  'AUDX-' || lpad((((themes.theme_no - 1) * 3) + variants.variant)::text, 3, '0'),
  jsonb_build_object(
    'family', 'Audio & Voice Annotation',
    'source_kind', 'public_media_url',
    'source', 'LibriVox',
    'theme', themes.title,
    'variant', chr(64 + variants.variant),
    'annotation_tool', 'text',
    'device_requirement', 'desktop',
    'labels', themes.label_set
  )
FROM themes
CROSS JOIN variants
CROSS JOIN audio_urls
ON CONFLICT (project_code) DO UPDATE
  SET title = EXCLUDED.title,
      description = EXCLUDED.description,
      instructions = EXCLUDED.instructions,
      pay_rate_usd = EXCLUDED.pay_rate_usd,
      status = 'open',
      marketplace_visible = true,
      work_type = 'audio',
      media_url = EXCLUDED.media_url,
      label_set = EXCLUDED.label_set,
      annotation_tool = 'text',
      device_requirement = 'desktop',
      difficulty = 2,
      tier_requirement = 1,
      asset_metadata = EXCLUDED.asset_metadata,
      updated_at = now();

COMMIT;
