\set ON_ERROR_STOP on
INSERT INTO public.gamdir_accounts(id,email,password_hash,status) VALUES
('00000000-0000-0000-0000-000000000001','worker@example.test','none','active'),
('00000000-0000-0000-0000-000000000002','admin@example.test','none','active'),
('00000000-0000-0000-0000-000000000003','legacy@example.test','none','active'),
('00000000-0000-0000-0000-000000000004','stale@example.test','none','active');
INSERT INTO public.gamdir_profiles(id,email,role,tier_level) VALUES
('00000000-0000-0000-0000-000000000001','worker@example.test','worker',0),
('00000000-0000-0000-0000-000000000002','admin@example.test','admin',0),
('00000000-0000-0000-0000-000000000003','legacy@example.test','worker',3),
('00000000-0000-0000-0000-000000000004','stale@example.test','worker',0);
DO $$
DECLARE
 w uuid := '00000000-0000-0000-0000-000000000001';
 a uuid := '00000000-0000-0000-0000-000000000002';
 l uuid := '00000000-0000-0000-0000-000000000003';
 u uuid := '00000000-0000-0000-0000-000000000004';
 d uuid;
 c uuid;
 att uuid;
 qs text[] := ARRAY['q01','q02','q03','q04','q05','q06','q07','q08','q09','q10'];
 qs2 text[] := ARRAY['q11','q12','q13','q14','q15','q16','q17','q18','q19','q20'];
 answers jsonb;
 passed boolean;
 status text;
 cooldown timestamptz;
 t int;
 caught boolean;
 cert text := '00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000010/certificate.pdf';
 resume text := '00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000010/resume.pdf';
 legacycert text := '00000000-0000-0000-0000-000000000003/00000000-0000-0000-0000-000000000011/certificate.pdf';
 stalecert text := '00000000-0000-0000-0000-000000000004/00000000-0000-0000-0000-000000000012/certificate.png';
 staleresume text := '00000000-0000-0000-0000-000000000004/00000000-0000-0000-0000-000000000012/resume.pdf';
 legacyresume text := '00000000-0000-0000-0000-000000000003/00000000-0000-0000-0000-000000000011/resume.pdf';
BEGIN
  caught := false;
  BEGIN PERFORM * FROM public.start_gamdir_assessment(w,qs,'2026-11-v3'); EXCEPTION WHEN OTHERS THEN caught := true; END;
  IF NOT caught THEN RAISE EXCEPTION 'Assessment started before documents were submitted'; END IF;
  INSERT INTO storage.objects(bucket_id,name) VALUES ('gamdir-qualification-documents',cert),('gamdir-qualification-documents',resume),('gamdir-qualification-documents',legacycert),('gamdir-qualification-documents',legacyresume),('gamdir-qualification-documents',stalecert),('gamdir-qualification-documents',staleresume);
  d := public.submit_gamdir_verification_v2(w,'TEST-123','Certalyx','Synthetic Worker',true,NULL,cert,resume);
  caught := false;
  BEGIN PERFORM * FROM public.start_gamdir_assessment(w,qs,'2026-11-v3'); EXCEPTION WHEN OTHERS THEN caught := true; END;
  IF NOT caught THEN RAISE EXCEPTION 'Assessment started before admin document approval'; END IF;
  PERFORM public.review_gamdir_certificate(d,a,'approved','Identity source: synthetic review for testing only',true);
  SELECT tier_level INTO t FROM public.gamdir_profiles WHERE id=w;
  IF t <> 0 THEN RAISE EXCEPTION 'Document approval unlocked tier prematurely'; END IF;

  SELECT challenge_id INTO c FROM public.start_gamdir_assessment(w,qs,'2026-11-v3');
  SELECT jsonb_agg(jsonb_build_object('question_id',q, 'value','test') ORDER BY ord) INTO answers FROM unnest(qs) WITH ORDINALITY AS item(q,ord);
  SELECT attempt_id, x.passed, x.review_status INTO att, passed, status FROM public.submit_gamdir_assessment_v2(w,c,8::smallint,answers,qs,'2026-11-v3') x;
  IF passed IS DISTINCT FROM true OR status <> 'approved' THEN RAISE EXCEPTION '8/10 must be automatically approved; got % %', passed,status; END IF;
  SELECT tier_level INTO t FROM public.gamdir_profiles WHERE id=w;
  IF t <> 1 THEN RAISE EXCEPTION '8/10 pass did not immediately raise tier to 1'; END IF;
  IF NOT public.gamdir_qualification_is_complete(w) THEN RAISE EXCEPTION 'Automatic pass and approved documents did not unlock qualification'; END IF;
  IF has_function_privilege('service_role', 'public.review_gamdir_assessment_attempt(uuid,uuid,text,text)', 'EXECUTE') THEN RAISE EXCEPTION 'Service role can still invoke manual assessment review'; END IF;

  INSERT INTO public.gamdir_assessment_attempts(id,user_id,score,passed,answers,assessment_version,submitted_at,review_status,cooldown_until)
    VALUES ('00000000-0000-0000-0000-000000000099',w,7,false,'[]','2026-11-v3',clock_timestamp() + interval '1 second','not_required',clock_timestamp() + interval '24 hours');
  IF public.gamdir_qualification_is_complete(w) THEN RAISE EXCEPTION 'A newer failed attempt did not close qualification access'; END IF;
  DELETE FROM public.gamdir_assessment_attempts WHERE id='00000000-0000-0000-0000-000000000099';

  -- A prior tier is not a replacement for the mandatory document-first process.
  d := public.submit_gamdir_verification_v2(l,'TEST-LEGACY','Certalyx','Synthetic Legacy',true,NULL,legacycert,legacyresume);
  PERFORM public.review_gamdir_certificate(d,a,'approved','Identity source: synthetic review for testing only',true);
  SELECT challenge_id INTO c FROM public.start_gamdir_assessment(l,qs,'2026-11-v3');
  IF c IS NULL THEN RAISE EXCEPTION 'Previously qualified user cannot requalify'; END IF;
  SELECT attempt_id, x.review_status INTO att, status FROM public.submit_gamdir_assessment_v2(l,c,8::smallint,answers,qs,'2026-11-v3') x;
  IF status <> 'approved' OR NOT public.gamdir_qualification_is_complete(l) THEN RAISE EXCEPTION 'Legacy user did not auto-qualify after verified document review'; END IF;
  SELECT tier_level INTO t FROM public.gamdir_profiles WHERE id=l;
  IF t <> 3 THEN RAISE EXCEPTION 'Requalification reduced an existing higher tier'; END IF;
  caught := false;
  BEGIN PERFORM public.submit_gamdir_verification(w,'TEST','Certalyx','Synthetic',true,NULL); EXCEPTION WHEN OTHERS THEN caught := true; END;
  IF NOT caught THEN RAISE EXCEPTION 'Legacy ID-only submission bypassed document uploads'; END IF;
  IF has_function_privilege('authenticated', 'public.submit_gamdir_assessment_v2(uuid,uuid,smallint,jsonb,text[],text)', 'EXECUTE') THEN RAISE EXCEPTION 'Authenticated clients can submit arbitrary scores'; END IF;

  d := public.submit_gamdir_verification_v2(u,'TEST-STALE','Certalyx','Synthetic Stale',true,NULL,stalecert,staleresume);
  PERFORM public.review_gamdir_certificate(d,a,'approved','Identity source: synthetic review for testing only',true);
  SELECT challenge_id INTO c FROM public.start_gamdir_assessment(u,qs,'2026-11-v3');
  SELECT jsonb_agg(jsonb_build_object('question_id',q, 'value','fixture') ORDER BY ord) INTO answers FROM unnest(qs) WITH ORDINALITY AS item(q,ord);
  SELECT x.passed, x.review_status, x.cooldown_until INTO passed,status,cooldown FROM public.submit_gamdir_assessment_v2(u,c,7::smallint,answers,qs,'2026-11-v3') x;
  IF passed IS DISTINCT FROM false OR status <> 'not_required' OR cooldown <= clock_timestamp() THEN RAISE EXCEPTION 'Failed attempt must show failed and enforce 24-hour cooldown'; END IF;
  caught := false;
  BEGIN PERFORM * FROM public.start_gamdir_assessment(u,qs2,'2026-11-v3'); EXCEPTION WHEN OTHERS THEN caught := SQLERRM = 'assessment_cooldown'; END;
  IF NOT caught THEN RAISE EXCEPTION '24-hour failure cooldown was not enforced'; END IF;
  UPDATE public.gamdir_assessment_attempts SET cooldown_until = clock_timestamp() - interval '1 second' WHERE user_id=u;
  SELECT challenge_id INTO c FROM public.start_gamdir_assessment(u,qs2,'2026-11-v3');
  SELECT jsonb_agg(jsonb_build_object('question_id',q, 'value','fixture') ORDER BY ord) INTO answers FROM unnest(qs2) WITH ORDINALITY AS item(q,ord);
  UPDATE public.gamdir_verifications SET status = 'rejected' WHERE id = d;
  caught := false;
  BEGIN PERFORM * FROM public.submit_gamdir_assessment_v2(u,c,8::smallint,answers,qs2,'2026-11-v3'); EXCEPTION WHEN OTHERS THEN caught := true; END;
  IF NOT caught THEN RAISE EXCEPTION 'Revoked documents allowed assessment submission'; END IF;
  UPDATE public.gamdir_verifications SET status = 'approved' WHERE id = d;
  UPDATE public.gamdir_assessment_challenges SET verification_id = NULL WHERE id = c;
  caught := false;
  BEGIN PERFORM * FROM public.submit_gamdir_assessment_v2(u,c,8::smallint,answers,qs2,'2026-11-v3'); EXCEPTION WHEN OTHERS THEN caught := true; END;
  IF NOT caught THEN RAISE EXCEPTION 'Unbound/stale challenge allowed assessment submission'; END IF;
  DELETE FROM storage.objects WHERE bucket_id = 'gamdir-qualification-documents' AND name = resume;
  IF public.gamdir_qualification_is_complete(w) THEN RAISE EXCEPTION 'Missing private document did not close access'; END IF;
  IF has_function_privilege('anon', 'public.start_gamdir_assessment(uuid,text[],text)', 'EXECUTE') THEN RAISE EXCEPTION 'Anonymous clients can invoke assessment RPC'; END IF;
  RAISE NOTICE 'PASS: admin-reviewed documents, automatic 8/10 pass approval and tier unlock, 24-hour failure cooldown, legacy requalification, and RPC permissions';
END $$;
