-- Loaded by interview-review.test.ts after the fixture and actual production
-- RPCs. Every assertion runs against PostgreSQL, not source-code patterns.

DO $$
BEGIN
  PERFORM pg_temp.ir_assert((SELECT count(*) = 3 FROM public.gamdir_voice_interviews
    WHERE user_id IN (pg_temp.ir_id(13),pg_temp.ir_id(17),pg_temp.ir_id(18)) AND status IN ('rejected','pending_review')
      AND NOT auto_approved AND reviewed_at IS NULL AND reviewed_by IS NULL),
    'backfill revokes historical automatic low/null-score approvals');
  PERFORM pg_temp.ir_assert(NOT public.gamdir_voice_interview_is_approved(pg_temp.ir_id(18))
    AND NOT public.gamdir_voice_interview_is_approved(pg_temp.ir_id(17)), 'backfilled low/null score cannot unlock documents');
  PERFORM pg_temp.ir_assert(public.gamdir_voice_interview_is_approved(pg_temp.ir_id(13)), 'explicit exemption survives backfill');
  PERFORM pg_temp.ir_assert(public.gamdir_voice_interview_is_approved(pg_temp.ir_id(15))
    AND public.gamdir_voice_interview_is_approved(pg_temp.ir_id(16)), 'genuine manual and >=80 automatic history survives');
  PERFORM pg_temp.ir_assert((SELECT reviewed_by = pg_temp.ir_id(1) AND reviewed_at = '2026-12-01 00:02:00+00'
    FROM public.gamdir_voice_interviews WHERE user_id = pg_temp.ir_id(15)), 'backfill preserves administrator identity and timestamp');
  PERFORM public.gamdir_interview_review((SELECT id FROM public.gamdir_voice_interviews WHERE user_id = pg_temp.ir_id(18)),
    pg_temp.ir_id(1),'approved','Historical answer reviewed carefully.');
  PERFORM pg_temp.ir_assert((SELECT previous_status = 'pending_review' AND decision = 'approved' AND score = 45
    FROM public.gamdir_interview_review_events WHERE user_id = pg_temp.ir_id(18)), 'backfilled historical rejection remains reviewable');
  PERFORM pg_temp.ir_assert(EXISTS(SELECT 1 FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1)) WHERE user_id=pg_temp.ir_id(17) AND status='pending_review' AND overall_score IS NULL), 'unconfirmed historical score is visible for manual review');
  PERFORM public.gamdir_interview_review((SELECT id FROM public.gamdir_voice_interviews WHERE user_id=pg_temp.ir_id(17)), pg_temp.ir_id(1), 'rejected', 'The original score could not be confirmed.');
END;
$$;

-- Start an actual interview and record all five answers using production RPCs.
CREATE FUNCTION pg_temp.ir_record_five(worker integer, score numeric) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE interview uuid; answer_result record; n integer;
BEGIN
  SELECT interview_id INTO interview FROM public.gamdir_interview_start(pg_temp.ir_id(worker),
    'gamdir_interview_' || gen_random_uuid(),'Tell me about your relevant experience.');
  FOR n IN 0..4 LOOP
    SELECT * INTO answer_result FROM public.gamdir_interview_record_answer(interview,pg_temp.ir_id(worker),n,
      'Describe a careful quality check.','I check the work against the instructions.',score,
      'Clear response.','private/answer-' || n || '.webm',12000,'What would you do next?',false);
    PERFORM pg_temp.ir_assert(answer_result.next_index = n + 1 AND answer_result.status = 'in_progress', 'five ordered answer transitions');
  END LOOP;
  PERFORM pg_temp.ir_assert(answer_result.overall_score = trunc(score,1), 'record-answer score truncates before numeric(4,1) storage');
  RETURN interview;
END;
$$;

DO $$
DECLARE worker integer; raw_score numeric; interview uuid; result record; row_data record;
BEGIN
  FOR worker,raw_score IN SELECT * FROM (VALUES(3,79.9::numeric),(4,80::numeric),(5,79.99::numeric)) cases(worker,score) LOOP
    interview := pg_temp.ir_record_five(worker,raw_score);
    SELECT * INTO result FROM public.gamdir_interview_complete_final(interview,pg_temp.ir_id(worker),
      'Do you have a question about Gamdir?','What happens next?','Upload documents after approval.','private/final.webm');
    PERFORM pg_temp.ir_assert(result.overall_score = trunc(raw_score,1) AND result.attempts_remaining = 9 AND NOT result.locked,
      'completion returns unrounded threshold score, actual remaining attempts, and lock state');
    IF raw_score < 80 THEN
      PERFORM pg_temp.ir_assert(result.status = 'pending_review' AND NOT result.auto_approved AND result.recommendation = 'reject',
        '79.9 and raw 79.99 require administrator review, never automatic approval');
      PERFORM pg_temp.ir_assert(NOT public.gamdir_voice_interview_is_approved(pg_temp.ir_id(worker)), 'pending interview keeps document gate locked');
    ELSE
      PERFORM pg_temp.ir_assert(result.status = 'approved' AND result.auto_approved AND result.recommendation = 'approve', '80 is an automatic pass');
      PERFORM pg_temp.ir_assert(public.gamdir_voice_interview_is_approved(pg_temp.ir_id(worker)), 'natural pass unlocks interview gate');
    END IF;
    SELECT * INTO row_data FROM public.gamdir_voice_interviews WHERE id = interview;
    PERFORM pg_temp.ir_assert(row_data.current_index = 5 AND jsonb_array_length(row_data.answers) = 5
      AND row_data.final_transcript = 'What happens next?' AND row_data.completed_at IS NOT NULL
      AND row_data.audio_delete_after BETWEEN row_data.completed_at + interval '24 hours' AND row_data.completed_at + interval '24 hours 1 second',
      'completion persists final answer and preserves the 24-hour audio privacy window');
    PERFORM pg_temp.ir_assert(row_data.reviewed_by IS NULL AND
      ((raw_score < 80 AND row_data.reviewed_at IS NULL) OR (raw_score >= 80 AND row_data.reviewed_at IS NOT NULL)),
      'automatic completion cannot fabricate an administrator reviewer');
    PERFORM pg_temp.ir_assert(NOT public.gamdir_qualification_is_complete(pg_temp.ir_id(worker)), 'interview alone never grants task qualification');
    PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_complete_final(%L,%L,''q'',''t'',''a'',''p'')',interview,pg_temp.ir_id(worker)),
      'P0001','interview_final_question_already_submitted');
  END LOOP;
END;
$$;

-- Submission uses the ACTUAL document RPC from 202612120003. Stored files exist
-- before this call, so denial before review is specifically the interview gate.
CREATE FUNCTION pg_temp.ir_document_paths(worker integer) RETURNS TABLE(certificate text,resume text) LANGUAGE sql AS $$
  SELECT pg_temp.ir_id(worker)::text || '/00000000-0000-0000-0000-000000000999/certificate.pdf',
    pg_temp.ir_id(worker)::text || '/00000000-0000-0000-0000-000000000999/resume.pdf';
$$;
INSERT INTO storage.objects(bucket_id,name)
SELECT 'gamdir-qualification-documents',path FROM generate_series(3,5) worker
CROSS JOIN LATERAL pg_temp.ir_document_paths(worker) paths
CROSS JOIN LATERAL (VALUES(paths.certificate),(paths.resume)) files(path);

DO $$
DECLARE interview uuid; cert text; resume_path text; verification uuid; worker integer; before_review timestamptz; after_review timestamptz;
BEGIN
  SELECT id INTO interview FROM public.gamdir_voice_interviews WHERE user_id = pg_temp.ir_id(3);
  SELECT certificate,resume INTO cert,resume_path FROM pg_temp.ir_document_paths(3);
  PERFORM pg_temp.ir_expect_error(format('SELECT public.submit_gamdir_verification_v2(%L,''CERT-3'',''Issuer'',''Worker Three'',true,NULL,%L,%L)',
    pg_temp.ir_id(3),cert,resume_path),'P0001','interview_not_approved');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_start(%L,%L,''Another valid opening question.'')',
    pg_temp.ir_id(3),'gamdir_interview_' || gen_random_uuid()),'P0001','interview_already_open');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',''A valid reason for approval.'')',interview,pg_temp.ir_id(4)),
    '42501','admin_required');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',''A valid reason for approval.'')',interview,pg_temp.ir_id(2)),
    '42501','admin_required');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,NULL,''A valid reason for approval.'')',interview,pg_temp.ir_id(1)),
    'P0001','interview_decision_invalid');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approve'',''A valid reason for approval.'')',interview,pg_temp.ir_id(1)),
    'P0001','interview_decision_invalid');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',''too short'')',interview,pg_temp.ir_id(1)),
    'P0001','interview_reason_required');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',%L)',interview,pg_temp.ir_id(1),repeat('x',601)),
    'P0001','interview_reason_required');
  PERFORM pg_temp.ir_assert(NOT EXISTS(SELECT 1 FROM public.gamdir_interview_review_events WHERE interview_id = interview),
    'unauthorized and malformed decisions leave no audit');
  before_review := clock_timestamp();
  PERFORM public.gamdir_interview_review(interview,pg_temp.ir_id(1),'approved','  Answers checked by the administrator.  ');
  after_review := clock_timestamp();
  PERFORM pg_temp.ir_assert((SELECT i.status = 'approved' AND NOT i.auto_approved AND i.reviewed_by = pg_temp.ir_id(1)
      AND e.admin_id = i.reviewed_by AND e.user_id = i.user_id AND e.interview_id = i.id
      AND e.previous_status = 'pending_review' AND e.decision = 'approved' AND e.score = 79.9
      AND e.note = 'Answers checked by the administrator.' AND e.created_at = i.reviewed_at
      AND i.updated_at = i.reviewed_at AND i.last_activity_at = i.reviewed_at
      AND e.created_at BETWEEN before_review AND after_review AND i.rejection_reason IS NULL
    FROM public.gamdir_voice_interviews i JOIN public.gamdir_interview_review_events e ON e.interview_id = i.id WHERE i.id = interview),
    'manual approval and audit share exact administrator, timestamp, score, previous state, and trimmed note');
  PERFORM pg_temp.ir_assert(public.gamdir_voice_interview_is_approved(pg_temp.ir_id(3)), 'manual approval uses the SAME interview gate as natural approval');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''rejected'',''Attempting a second decision.'')',interview,pg_temp.ir_id(1)),
    'P0001','interview_review_not_pending');
  PERFORM pg_temp.ir_assert((SELECT count(*) = 1 FROM public.gamdir_interview_review_events WHERE interview_id = interview), 'approval cannot be decided twice');

  -- Manual and natural approval both unlock the real document submission RPC,
  -- but qualification stays false until approved/reviewed/private stored docs.
  FOR worker IN 3..4 LOOP
    SELECT certificate,resume INTO cert,resume_path FROM pg_temp.ir_document_paths(worker);
    verification := public.submit_gamdir_verification_v2(pg_temp.ir_id(worker),'CERT-' || worker,'Issuer','Worker ' || worker,true,NULL,cert,resume_path);
    PERFORM pg_temp.ir_assert((SELECT status = 'pending' AND reviewed_at IS NULL AND reviewed_by IS NULL
      FROM public.gamdir_verifications WHERE id = verification), 'document submission persists awaiting administrator review');
    PERFORM pg_temp.ir_assert(NOT public.gamdir_qualification_is_complete(pg_temp.ir_id(worker)), 'pending documents cannot grant task qualification');
    UPDATE public.gamdir_verifications SET status = 'approved' WHERE id = verification;
    PERFORM pg_temp.ir_assert(NOT public.gamdir_qualification_is_complete(pg_temp.ir_id(worker)), 'unreviewed approved documents cannot grant tasks');
    UPDATE public.gamdir_verifications SET reviewed_by = pg_temp.ir_id(1),reviewed_at = clock_timestamp() WHERE id = verification;
    DELETE FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = resume_path;
    INSERT INTO storage.objects(bucket_id,name) VALUES('wrong-public-bucket',resume_path);
    PERFORM pg_temp.ir_assert(NOT public.gamdir_qualification_is_complete(pg_temp.ir_id(worker)), 'same resume path in public/wrong bucket cannot grant tasks');
    INSERT INTO storage.objects(bucket_id,name) VALUES('gamdir-qualification-documents',resume_path);
    PERFORM pg_temp.ir_assert(public.gamdir_qualification_is_complete(pg_temp.ir_id(worker)), 'manual and natural approvals qualify identically with reviewed private documents');
    DELETE FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = cert;
    PERFORM pg_temp.ir_assert(NOT public.gamdir_qualification_is_complete(pg_temp.ir_id(worker)), 'missing private certificate revokes task qualification');
    INSERT INTO storage.objects(bucket_id,name) VALUES('gamdir-qualification-documents',cert);
    PERFORM pg_temp.ir_assert(public.gamdir_qualification_is_complete(pg_temp.ir_id(worker)), 'restored private certificate restores qualification');
    -- The latest verification alone governs the document stage.
    INSERT INTO public.gamdir_verifications(user_id,status,submitted_at) VALUES(pg_temp.ir_id(worker),'pending',clock_timestamp() + interval '1 second') RETURNING id INTO verification;
    PERFORM pg_temp.ir_assert(NOT public.gamdir_qualification_is_complete(pg_temp.ir_id(worker)), 'new pending verification supersedes old approved documents');
    DELETE FROM public.gamdir_verifications WHERE id = verification;
  END LOOP;
END;
$$;

DO $$
DECLARE interview uuid; old_interview uuid; new_interview uuid; n integer; result record;
BEGIN
  interview := pg_temp.ir_seed(6,40);
  PERFORM public.gamdir_interview_review(interview,pg_temp.ir_id(1),'rejected','  The submitted answers lack sufficient detail.  ');
  PERFORM pg_temp.ir_assert((SELECT status = 'rejected' AND NOT auto_approved AND reviewed_by = pg_temp.ir_id(1)
    AND reviewed_at IS NOT NULL AND rejection_reason = 'The submitted answers lack sufficient detail.'
    FROM public.gamdir_voice_interviews WHERE id = interview), 'administrator rejection is persisted with reason and reviewer');
  PERFORM pg_temp.ir_assert(NOT public.gamdir_voice_interview_is_approved(pg_temp.ir_id(6)), 'rejection leaves interview gate locked');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',''Trying to reverse a final decision.'')',interview,pg_temp.ir_id(1)),
    'P0001','interview_review_not_pending');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''rejected'',''Trying to reject the attempt twice.'')',interview,pg_temp.ir_id(1)),
    'P0001','interview_review_not_pending');
  PERFORM pg_temp.ir_assert((SELECT count(*) = 1 FROM public.gamdir_interview_review_events WHERE interview_id = interview), 'final rejection has exactly one audit event');
  PERFORM pg_temp.ir_assert((SELECT e.decision = 'rejected' AND e.previous_status = 'pending_review'
    AND e.created_at = i.reviewed_at AND e.note = i.rejection_reason
    FROM public.gamdir_interview_review_events e JOIN public.gamdir_voice_interviews i ON i.id = e.interview_id WHERE i.id = interview), 'rejection audit matches the final decision exactly');
  -- Consume the raw-79.99 case to keep the later queue deterministic.
  PERFORM public.gamdir_interview_review((SELECT id FROM public.gamdir_voice_interviews WHERE user_id = pg_temp.ir_id(5)),
    pg_temp.ir_id(1),'rejected','Below the required automatic threshold.');

  old_interview := pg_temp.ir_seed(7,60,'rejected',1,'2026-12-01 00:00:00+00');
  SELECT interview_id INTO new_interview FROM public.gamdir_interview_start(pg_temp.ir_id(7),
    'gamdir_interview_' || gen_random_uuid(),'Tell us about your experience again.');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',''Old attempt must not be approved.'')',old_interview,pg_temp.ir_id(1)),
    'P0001','interview_review_not_pending');
  PERFORM pg_temp.ir_assert((SELECT status = 'in_progress' AND attempt_number = 2 FROM public.gamdir_voice_interviews WHERE id = new_interview), 'retry remains untouched by denied stale review');
  PERFORM pg_temp.ir_assert(NOT EXISTS(SELECT 1 FROM public.gamdir_interview_review_events WHERE interview_id = old_interview), 'stale review creates no audit');

  -- Nine historical failures + a genuine tenth start/five answers/completion.
  FOR n IN 1..9 LOOP
    PERFORM pg_temp.ir_seed(8,30,'rejected',n,clock_timestamp() - interval '10 days' + n * interval '1 minute');
  END LOOP;
  interview := pg_temp.ir_record_five(8,65);
  SELECT * INTO result FROM public.gamdir_interview_complete_final(interview,pg_temp.ir_id(8),'Final question?','What next?','Review next.','private/final.webm');
  PERFORM pg_temp.ir_assert(result.status = 'pending_review' AND result.attempts_remaining = 0 AND result.locked, 'tenth failed automatic result is locked but pending manual review');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_start(%L,%L,''An eleventh attempt is not permitted.'')',
    pg_temp.ir_id(8),'gamdir_interview_' || gen_random_uuid()),'P0001','interview_attempts_exhausted');
  PERFORM public.gamdir_interview_review(interview,pg_temp.ir_id(1),'approved','All ten attempts used; answers reviewed manually.');
  PERFORM pg_temp.ir_assert(public.gamdir_voice_interview_is_approved(pg_temp.ir_id(8))
    AND (SELECT count(*) = 10 FROM public.gamdir_voice_interviews WHERE user_id = pg_temp.ir_id(8)), 'exhausted retries do not prohibit manual approval or reset lifetime count');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_start(%L,%L,''An approved worker needs no retry.'')',
    pg_temp.ir_id(8),'gamdir_interview_' || gen_random_uuid()),'P0001','interview_not_required');
END;
$$;

-- Qualification gate is resistant to malformed/fabricated approval rows.
DO $$
DECLARE interview uuid;
BEGIN
  interview := pg_temp.ir_seed(14,79.99,'approved');
  UPDATE public.gamdir_voice_interviews SET auto_approved = true,overall_score = 80 WHERE id = interview;
  PERFORM pg_temp.ir_assert(NOT public.gamdir_voice_interview_is_approved(pg_temp.ir_id(14)), 'rounded overall 80 cannot hide a raw answer average below 80');
  UPDATE public.gamdir_voice_interviews SET auto_approved = false WHERE id = interview;
  PERFORM pg_temp.ir_assert(NOT public.gamdir_voice_interview_is_approved(pg_temp.ir_id(14)), 'manual approval without admin identity/timestamp is invalid');
  UPDATE public.gamdir_voice_interviews SET reviewed_by = pg_temp.ir_id(1) WHERE id = interview;
  PERFORM pg_temp.ir_assert(NOT public.gamdir_voice_interview_is_approved(pg_temp.ir_id(14)), 'manual approval without timestamp is invalid');
  UPDATE public.gamdir_voice_interviews SET reviewed_at = clock_timestamp(),answers = '[{"score":80}]' WHERE id = interview;
  PERFORM pg_temp.ir_assert(NOT public.gamdir_voice_interview_is_approved(pg_temp.ir_id(14)), 'manual approval still requires all five answers');
END;
$$;

-- Fully deterministic queue: latest attempt only, actual COUNT(*) not attempt
-- number, latest nonblank holder name (or SQL NULL), window count before LIMIT.
SELECT pg_temp.ir_seed(9,30,'rejected',1,'2026-12-02 00:00:00+00');
SELECT pg_temp.ir_seed(9,40,'rejected',2,'2026-12-03 00:00:00+00');
SELECT pg_temp.ir_seed(9,70,'pending_review',3,'2026-12-04 00:00:00+00');
SELECT pg_temp.ir_seed(10,55,'expired',2,'2026-12-02 00:00:00+00');
SELECT pg_temp.ir_seed(10,65,'rejected',6,'2026-12-05 00:00:00+00');
SELECT pg_temp.ir_seed(11,50,'pending_review'); -- inactive worker excluded
SELECT pg_temp.ir_seed(12,50,'pending_review'); -- contributor excluded
SELECT pg_temp.ir_seed(21,50,'rejected',1,'2026-12-02 00:00:00+00');
SELECT pg_temp.ir_seed(21,50,'expired',2,'2026-12-06 00:00:00+00'); -- latest expired hides old failure
SELECT pg_temp.ir_seed(22,50,'pending_review');
UPDATE public.gamdir_voice_interviews SET answers = '[]' WHERE user_id = pg_temp.ir_id(22);
SELECT pg_temp.ir_seed(23,50,'pending_review');
UPDATE public.gamdir_voice_interviews SET completed_at = NULL WHERE user_id = pg_temp.ir_id(23);
-- Equal created_at uses descending id as deterministic latest-attempt tie-break.
SELECT pg_temp.ir_seed(24,50,'rejected',1,'2026-12-06 00:00:00+00');
UPDATE public.gamdir_voice_interviews SET id = pg_temp.ir_id(2401) WHERE user_id = pg_temp.ir_id(24);
SELECT pg_temp.ir_seed(24,60,'rejected',2,'2026-12-06 00:00:00+00');
UPDATE public.gamdir_voice_interviews SET id = pg_temp.ir_id(2402) WHERE user_id = pg_temp.ir_id(24) AND id <> pg_temp.ir_id(2401);
INSERT INTO public.gamdir_verifications(user_id,holder_name,submitted_at) VALUES
  (pg_temp.ir_id(9),'Older Name','2026-12-01 00:00:00+00'),
  (pg_temp.ir_id(9),'Latest Valid Name','2026-12-02 00:00:00+00'),
  (pg_temp.ir_id(9),'   ','2026-12-03 00:00:00+00'),
  (pg_temp.ir_id(10),NULL,'2026-12-01 00:00:00+00'),
  (pg_temp.ir_id(10),'   ','2026-12-02 00:00:00+00');
DO $$
DECLARE first_page record; second_page record; third_page record;
BEGIN
  PERFORM pg_temp.ir_assert((SELECT count(*) = 3 AND min(total_count) = 3 AND max(total_count) = 3
    FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1),25,0)), 'queue filters inactive, contributor, exempt, reviewed, incomplete, and nonlatest attempts');
  SELECT * INTO first_page FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1),1,0);
  SELECT * INTO second_page FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1),1,1);
  SELECT * INTO third_page FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1),1,2);
  PERFORM pg_temp.ir_assert(first_page.user_id = pg_temp.ir_id(9) AND first_page.name = 'Latest Valid Name'
    AND first_page.email = 'worker-9@fixture.invalid' AND first_page.attempts_used = 3
    AND first_page.attempt_number = 3 AND first_page.total_count = 3 AND first_page.status = 'pending_review', 'first page returns latest attempt, name fallback and count before pagination');
  PERFORM pg_temp.ir_assert(second_page.user_id = pg_temp.ir_id(10) AND second_page.name IS NULL
    AND second_page.email = 'no-name@fixture.invalid' AND second_page.attempts_used = 2
    AND second_page.attempt_number = 6 AND second_page.total_count = 3 AND second_page.status = 'rejected', 'missing holder name is NULL, email retained, attempts_used is real row count');
  PERFORM pg_temp.ir_assert(third_page.interview_id = pg_temp.ir_id(2402) AND third_page.attempts_used = 2 AND third_page.total_count = 3,
    'created_at tie selects the highest id and pagination is stable');
  PERFORM pg_temp.ir_assert(NOT EXISTS(SELECT 1 FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1),1,3)), 'offset beyond queue is empty');
  PERFORM pg_temp.ir_assert((SELECT count(*) = 3 FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1),NULL,NULL)), 'NULL pagination uses defaults');
  PERFORM pg_temp.ir_assert((SELECT user_id = pg_temp.ir_id(9) FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1),0,-1)), 'zero limit and negative offset clamp safely');
  PERFORM pg_temp.ir_expect_error(format('SELECT * FROM public.gamdir_interview_review_queue(%L)',pg_temp.ir_id(4)), '42501','admin_required');
  PERFORM pg_temp.ir_expect_error(format('SELECT * FROM public.gamdir_interview_review_queue(%L)',pg_temp.ir_id(2)), '42501','admin_required');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',''An older tied attempt is stale.'')',pg_temp.ir_id(2401),pg_temp.ir_id(1)),
    'P0001','interview_review_not_pending');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',''An inactive worker is ineligible.'')',
    (SELECT id FROM public.gamdir_voice_interviews WHERE user_id = pg_temp.ir_id(11)),pg_temp.ir_id(1)), 'P0001','interview_account_ineligible');
  PERFORM pg_temp.ir_expect_error(format('SELECT public.gamdir_interview_review(%L,%L,''approved'',''A contributor is not an eligible worker.'')',
    (SELECT id FROM public.gamdir_voice_interviews WHERE user_id = pg_temp.ir_id(12)),pg_temp.ir_id(1)), 'P0001','interview_account_ineligible');
END;
$$;

-- Score validation executes the real answer RPC. Invalid final stored answers
-- must also be rejected rather than slipping through completion as a pass.
DO $$
DECLARE interview uuid; invalid_score text;
BEGIN
  SELECT interview_id INTO interview FROM public.gamdir_interview_start(pg_temp.ir_id(25),
    'gamdir_interview_' || gen_random_uuid(),'Tell us how you check your work.');
  FOREACH invalid_score IN ARRAY ARRAY['NULL','''NaN''::numeric','''Infinity''::numeric','''-Infinity''::numeric','-1','101'] LOOP
    PERFORM pg_temp.ir_expect_error(format('SELECT * FROM public.gamdir_interview_record_answer(%L,%L,0,''Question'',''Transcript'',%s,''Feedback'',''audio.webm'',12000,''Next question'',false)',
      interview,pg_temp.ir_id(25),invalid_score),'P0001','interview_score_invalid');
  END LOOP;
  PERFORM pg_temp.ir_assert((SELECT answers = '[]'::jsonb AND current_index = 0 FROM public.gamdir_voice_interviews WHERE id = interview), 'invalid answer scores leave the attempt unchanged');
  UPDATE public.gamdir_voice_interviews SET answers = '[{"score":80},{"score":80},{"score":80},{"score":80},{"score":"NaN"}]',current_index = 5 WHERE id = interview;
  PERFORM pg_temp.ir_expect_error(format('SELECT * FROM public.gamdir_interview_complete_final(%L,%L,''q'',''t'',''a'',''p'')',interview,pg_temp.ir_id(25)), 'P0001','interview_score_invalid');
END;
$$;

-- ACLs are tested both through PostgreSQL privilege inspection and real denied
-- statements, so a public execute grant or accidental audit write grant fails.
DO $$
DECLARE role_name text; signature text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    FOREACH signature IN ARRAY ARRAY[
      'public.gamdir_voice_interview_is_approved(uuid)',
      'public.gamdir_interview_record_answer(uuid,uuid,integer,text,text,numeric,text,text,integer,text,boolean)',
      'public.gamdir_interview_complete_final(uuid,uuid,text,text,text,text)',
      'public.gamdir_interview_review(uuid,uuid,text,text)',
      'public.gamdir_interview_review_queue(uuid,integer,integer)',
      'public.gamdir_interview_review_queue_v2(uuid,integer,integer,text,boolean)'
    ] LOOP
      PERFORM pg_temp.ir_assert(NOT has_function_privilege(role_name,signature,'EXECUTE'), role_name || ' has no execute: ' || signature);
    END LOOP;
    PERFORM pg_temp.ir_assert(NOT has_table_privilege(role_name,'public.gamdir_interview_review_events','SELECT,INSERT,UPDATE,DELETE,TRUNCATE'), role_name || ' has no audit privileges');
  END LOOP;
  PERFORM pg_temp.ir_assert(has_table_privilege('service_role','public.gamdir_interview_review_events','SELECT')
    AND NOT has_table_privilege('service_role','public.gamdir_interview_review_events','INSERT,UPDATE,DELETE,TRUNCATE'), 'service audit access is read-only');
  PERFORM pg_temp.ir_assert((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.gamdir_interview_review_events'::regclass), 'audit RLS enabled');
END;
$$;

SET LOCAL ROLE anon;
SELECT pg_temp.ir_expect_error('SELECT id FROM public.gamdir_interview_review_events','42501','permission denied');
SELECT pg_temp.ir_expect_error('SELECT public.gamdir_voice_interview_is_approved(NULL)','42501','permission denied');
SELECT pg_temp.ir_expect_error('SELECT public.gamdir_interview_review(NULL,NULL,''approved'',''A sufficiently long reason.'')','42501','permission denied');
SELECT pg_temp.ir_expect_error('SELECT * FROM public.gamdir_interview_review_queue(NULL)','42501','permission denied');
SELECT pg_temp.ir_expect_error('SELECT * FROM public.gamdir_interview_review_queue_v2(NULL,25,0,'''',true)','42501','permission denied');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.ir_expect_error('SELECT id FROM public.gamdir_interview_review_events','42501','permission denied');
SELECT pg_temp.ir_expect_error('SELECT public.gamdir_interview_review(NULL,NULL,''approved'',''A sufficiently long reason.'')','42501','permission denied');
SELECT pg_temp.ir_expect_error('SELECT * FROM public.gamdir_interview_review_queue(NULL)','42501','permission denied');
SELECT pg_temp.ir_expect_error('SELECT * FROM public.gamdir_interview_review_queue_v2(NULL,25,0,'''',true)','42501','permission denied');
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT pg_temp.ir_assert((SELECT count(*) >= 5 FROM public.gamdir_interview_review_events), 'service role can read review audit');
SELECT pg_temp.ir_expect_error('UPDATE public.gamdir_interview_review_events SET note = ''Tampering with the decision.''','42501','permission denied');
SELECT pg_temp.ir_expect_error('DELETE FROM public.gamdir_interview_review_events','42501','permission denied');
SELECT pg_temp.ir_expect_error('INSERT INTO public.gamdir_interview_review_events DEFAULT VALUES','42501','permission denied');
SELECT pg_temp.ir_expect_error('TRUNCATE public.gamdir_interview_review_events','42501','permission denied');
-- The service role CAN invoke the definer RPC, which writes the audit even
-- though this exact caller was denied direct INSERT above.
SELECT public.gamdir_interview_review(pg_temp.ir_id(2402),pg_temp.ir_id(1),'approved','Service role calls the administrator decision RPC.');
SELECT pg_temp.ir_assert(public.gamdir_voice_interview_is_approved(pg_temp.ir_id(24)), 'service definer review unlocks the same gate');
SELECT pg_temp.ir_assert((SELECT count(*) = 2 AND min(total_count) = 2 FROM public.gamdir_interview_review_queue(pg_temp.ir_id(1))), 'successful service decision removes the queue row and changes total_count');
RESET ROLE;
SELECT pg_temp.ir_assert((SELECT count(*) = 1 FROM public.gamdir_interview_review_events WHERE interview_id = pg_temp.ir_id(2402)), 'service definer review writes exactly one audit event');
-- The new queue includes workers before their first interview, preserves
-- decision safety, excludes both automatic and manual passes, and searches
-- the latest available name and email case-insensitively.
INSERT INTO public.gamdir_verifications(user_id, holder_name, submitted_at)
VALUES(pg_temp.ir_id(34), 'No Attempt Ada', '2026-12-15 00:00:00+00');
SELECT pg_temp.ir_seed(33,75,'pending_review',1,'2026-12-16 00:00:00+00');
DO $$
DECLARE no_attempt record; pending record; matching record;
BEGIN
  SELECT * INTO no_attempt FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'',true)
    WHERE user_id = pg_temp.ir_id(34);
  PERFORM pg_temp.ir_assert(no_attempt.user_id = pg_temp.ir_id(34) AND no_attempt.interview_id IS NULL
    AND no_attempt.status = 'not_started' AND no_attempt.attempts_used = 0
    AND no_attempt.attempt_number IS NULL AND no_attempt.overall_score IS NULL
    AND no_attempt.queue_date IS NOT NULL AND NOT no_attempt.can_review,
    'active worker with no interview appears as non-decisionable');
  SELECT * INTO pending FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'',true)
    WHERE user_id = pg_temp.ir_id(33);
  PERFORM pg_temp.ir_assert(pending.status = 'pending_review' AND pending.overall_score = 75
    AND pending.attempts_used = 1 AND pending.can_review, 'below-80 pending attempt remains actionable');
  PERFORM pg_temp.ir_assert(NOT EXISTS(SELECT 1 FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'',true)
      WHERE user_id IN (pg_temp.ir_id(3),pg_temp.ir_id(4),pg_temp.ir_id(8),pg_temp.ir_id(15),pg_temp.ir_id(16),pg_temp.ir_id(24))),
    'natural and manual passes never appear');
  PERFORM pg_temp.ir_assert(EXISTS(SELECT 1 FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'',true)
      WHERE user_id = pg_temp.ir_id(5)), 'reviewed failed attempt remains visible until an interview pass');
  SELECT * INTO matching FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'nO aTtEmPt aDa',true);
  PERFORM pg_temp.ir_assert(matching.user_id = pg_temp.ir_id(34) AND matching.total_count = 1,
    'name search is case-insensitive and returns the filtered count');
  SELECT * INTO matching FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'WORKER-34@FIXTURE.INVALID',true);
  PERFORM pg_temp.ir_assert(matching.user_id = pg_temp.ir_id(34) AND matching.total_count = 1,
    'email search is case-insensitive');
  PERFORM pg_temp.ir_assert(NOT EXISTS(SELECT 1 FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'',false)
      WHERE user_id = pg_temp.ir_id(34)),
    'transcript-review scope excludes non-reviewable no-attempt accounts');
  PERFORM pg_temp.ir_assert(NOT EXISTS(SELECT 1 FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'',true) q
      WHERE public.gamdir_voice_interview_is_approved(q.user_id)),
    'no verified-passed account can leak into the all-unpassed queue');
END;
$$;
SET LOCAL ROLE service_role;
SELECT pg_temp.ir_assert(EXISTS(SELECT 1 FROM public.gamdir_interview_review_queue_v2(pg_temp.ir_id(1),100,0,'',true)
  WHERE user_id = pg_temp.ir_id(34)), 'service role can invoke the new queue RPC');
RESET ROLE;
SELECT 'INTERVIEW_REVIEW_SQL_ASSERTIONS_OK';
