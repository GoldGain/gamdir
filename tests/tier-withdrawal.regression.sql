-- LOCAL ISOLATED DATABASE ONLY, after migrations through 202612150005.
-- All fixtures and test-only timestamp settings are rolled back. Never production.
BEGIN;
CREATE FUNCTION pg_temp.tier_expect_error(p_sql text, p_expected text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF position(p_expected in v_message) = 0 THEN RAISE EXCEPTION 'Expected %, received %', p_expected, v_message; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected %, but query succeeded: %', p_expected, p_sql;
END;
$$;

DO $$
DECLARE
  a uuid := '897c83ca-2366-4a14-8815-53f6bcf83ad4';
  w uuid := '007d6dd1-b551-423a-981a-52cb5f5afb97';
  other uuid := 'b87f833e-efd8-4a61-b664-48e0cf719f90';
  banned_admin uuid := '10000000-0000-0000-0000-000000000001';
  banned_worker uuid := '10000000-0000-0000-0000-000000000002';
  c uuid := gen_random_uuid(); c2 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); t3 uuid := gen_random_uuid();
  t4 uuid := gen_random_uuid(); t5 uuid := gen_random_uuid();
  high_task uuid := gen_random_uuid(); sample_task uuid := gen_random_uuid();
  assignment uuid; submission uuid; stamp timestamptz; r record; n integer; first_id uuid;
BEGIN
  IF has_function_privilege('anon','public.admin_promote_gamdir_worker(uuid,uuid,integer,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.list_gamdir_admin_task_library_v3(uuid,text,uuid,text,integer,integer,integer)','EXECUTE')
    OR has_function_privilege('authenticated','public.create_gamdir_payout_request(uuid,numeric)','EXECUTE')
    OR has_table_privilege('service_role','public.gamdir_tier_events','DELETE')
    OR has_table_privilege('service_role','public.gamdir_tier_events','UPDATE') THEN
    RAISE EXCEPTION 'RPC or promotion audit privileges are unsafe';
  END IF;

  -- All filters compose; the count is over filtered rows before pagination.
  INSERT INTO public.gamdir_categories(id,name) VALUES(c,'Tier regression'),(c2,'Other category');
  INSERT INTO public.gamdir_tasks(id,title,description,instructions,category_id,tier_requirement,status,created_at,project_code,media_url,source_text,label_set,requires_upload) VALUES
    (t1,'Literal 100%_! result','Description one','Instructions one',c,1,'open','2026-12-01 01:00Z','REG-ONE','https://fixture.invalid/one','Source one','["TEXT"]',true),
    (t2,'Second result','Description two','needle-in-instructions',c,2,'archived','2026-12-03 01:00Z','REG-TWO',NULL,'Source two','["TEXT"]',false),
    (t3,'Third result',NULL,'Instructions three',c,2,'open','2026-12-02 01:00Z','REG-THREE',NULL,'Source three','["TEXT"]',false),
    (t4,'Fourth result','Description four','Instructions four',c2,3,'open','2026-12-04 01:00Z','REG-FOUR',NULL,'Source four','["TEXT"]',false),
    (t5,'Normalized legacy','Preserved paid legacy task','Instructions five',c,3,'open','2026-12-05 01:00Z','REG-FIVE',NULL,'Source five','["TEXT"]',false);
  UPDATE public.gamdir_profiles SET tier_level=3 WHERE id=other;
  assignment := public.admin_assign_gamdir_task(a,t1,w,NULL,NULL);
  PERFORM public.worker_start_gamdir_assignment(w,assignment);
  submission := public.worker_submit_gamdir_assignment(w,assignment,'{"spans":[{"start":0,"end":6,"text":"Source","label":"TEXT"}]}',NULL,'[{"path":"fixture.txt","name":"fixture.txt","size":6,"type":"text/plain"}]');
  assignment := public.admin_assign_gamdir_task(a,t1,other,NULL,NULL);
  PERFORM public.worker_start_gamdir_assignment(other,assignment);
  submission := public.worker_submit_gamdir_assignment(other,assignment,'{"spans":[{"start":0,"end":6,"text":"Source","label":"TEXT"}]}',NULL,'[{"path":"fixture.txt","name":"fixture.txt","size":6,"type":"text/plain"}]');
  PERFORM public.admin_review_gamdir_task_submission(a,submission,'approved','[QA passed: completeness, source grounding, label fidelity, precision, task criteria] Isolated tier regression approval.');
  SELECT * INTO r FROM public.list_gamdir_admin_task_library_v3(a,'100%_!',c,'open',1,0,1);
  IF r.id IS DISTINCT FROM t1 OR r.assigned_count<>2 OR r.active_count<>1 OR r.completed_count<>1 OR r.total_count<>1
    OR r.work_type IS DISTINCT FROM 'text' OR r.project_code IS DISTINCT FROM 'REG-ONE' OR r.pending_review_count<>1
    OR r.media_url IS DISTINCT FROM 'https://fixture.invalid/one' OR r.source_text IS DISTINCT FROM 'Source one'
    OR r.label_set IS DISTINCT FROM '["TEXT"]'::jsonb OR r.requires_upload IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Admin task return column order/type/count regression: %',row_to_json(r);
  END IF;
  SELECT * INTO r FROM public.list_gamdir_admin_task_library_v3(a,NULL,c,NULL,2,0,1);
  first_id := r.id;
  IF r.id IS DISTINCT FROM t3 OR r.total_count<>2 THEN RAISE EXCEPTION 'Open-first sorting or filtered count is wrong'; END IF;
  SELECT * INTO r FROM public.list_gamdir_admin_task_library_v3(a,NULL,c,NULL,2,1,1);
  IF r.id IS DISTINCT FROM t2 OR r.id=first_id OR r.total_count<>2 THEN RAISE EXCEPTION 'Pagination lost count or repeated a row'; END IF;
  SELECT count(*) INTO n FROM public.list_gamdir_admin_task_library_v3(a,'needle-in-instructions',c,'archived',2);
  IF n<>1 THEN RAISE EXCEPTION 'Instruction search was lost from v2'; END IF;
  SELECT count(*) INTO n FROM public.list_gamdir_admin_task_library_v3(a,'100%_!x');
  IF n<>0 THEN RAISE EXCEPTION 'Search wildcard characters were not treated literally'; END IF;
  SELECT count(*) INTO n FROM public.list_gamdir_admin_task_library_v3(a,NULL,c,'open',3);
  IF n<>1 THEN RAISE EXCEPTION 'Normalized legacy task cannot be filtered'; END IF;
  SELECT count(*) INTO n FROM public.list_gamdir_admin_task_library_v3(a,'   ',c,NULL,NULL,99,25);
  IF n<>0 THEN RAISE EXCEPTION 'Out-of-range offset returned rows'; END IF;
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L)',banned_admin),'admin_required');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L)',w),'admin_required');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,NULL,NULL,NULL,NULL,NULL,25)',a),'admin_task_page_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,NULL,NULL,NULL,NULL,0,NULL)',a),'admin_task_page_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,NULL,NULL,NULL,NULL,-1,25)',a),'admin_task_page_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,NULL,NULL,NULL,NULL,1000001,25)',a),'admin_task_page_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,NULL,NULL,NULL,NULL,0,101)',a),'admin_task_page_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,%L)',a,repeat('x',121)),'admin_task_query_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,NULL,NULL,%L)',a,'closed'),'admin_task_filter_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,NULL,NULL,NULL,0)',a),'admin_task_filter_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.list_gamdir_admin_task_library_v3(%L,NULL,NULL,NULL,6)',a),'admin_task_filter_invalid');

  -- Null targets never reach UPDATE/INSERT; no gaps, repeats, downgrades or banned actors.
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,NULL,%L)',a,w,'Valid promotion explanation'),'tier_promotion_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,0,%L)',a,w,'Valid promotion explanation'),'tier_promotion_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,4,%L)',a,w,'Valid promotion explanation'),'tier_promotion_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,NULL)',a,w),'tier_promotion_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,%L)',a,w,repeat('x',601)),'tier_promotion_invalid');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,3,%L)',a,w,'Valid promotion explanation'),'tier_promotion_order');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,%L)',banned_admin,w,'Valid promotion explanation'),'admin_required');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,%L)',w,other,'Valid promotion explanation'),'admin_required');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,%L)',a,banned_worker,'Valid promotion explanation'),'worker_inactive');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,%L)',a,gen_random_uuid(),'Valid promotion explanation'),'worker_not_found');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,%L)',a,a,'Valid promotion explanation'),'worker_not_found');

  INSERT INTO public.gamdir_tasks(id,title,instructions,tier_requirement,source_text,is_sample) VALUES
    (high_task,'Paid tier three','Tier three private instructions',3,'High source',false),
    (sample_task,'Top-tier sample','Sample instructions',3,'Sample source',true);
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_assign_gamdir_task(%L,%L,%L,NULL,NULL)',a,high_task,w),'task_tier_required');
  SELECT count(*) INTO n FROM public.get_gamdir_worker_task_details(w,high_task);
  IF n<>0 THEN RAISE EXCEPTION 'Below-tier worker read paid instructions directly from RPC'; END IF;
  assignment := public.admin_assign_gamdir_task(a,sample_task,w,NULL,NULL);
  IF assignment IS NULL OR NOT public.gamdir_worker_meets_task_tier(w,sample_task) THEN RAISE EXCEPTION 'Sample legacy tier exemption changed'; END IF;
  SELECT count(*) INTO n FROM public.worker_get_gamdir_task_workspace(w,assignment);
  IF n<>1 THEN RAISE EXCEPTION 'Sample workspace was blocked by historical tier'; END IF;
  PERFORM public.admin_promote_gamdir_worker(a,w,2,'  Demonstrated quality on prior tasks.  ');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,%L)',a,w,'Valid duplicate promotion explanation'),'tier_promotion_order');
  PERFORM public.admin_promote_gamdir_worker(a,w,3,'Demonstrated sustained high quality.');
  IF NOT EXISTS(SELECT 1 FROM public.gamdir_profiles WHERE id=w AND tier_level=3 AND tier_promotion_notice LIKE '%Tier 3%')
    OR (SELECT count(*) FROM public.gamdir_tier_events WHERE user_id=w)<>2
    OR NOT EXISTS(SELECT 1 FROM public.gamdir_tier_events WHERE user_id=w AND from_tier=1 AND to_tier=2 AND note='Demonstrated quality on prior tasks.') THEN
    RAISE EXCEPTION 'Sequential promotion/notice/audit was not atomic';
  END IF;
  INSERT INTO public.gamdir_email_events(kind) VALUES('tier_promoted');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_promote_gamdir_worker(%L,%L,2,%L)',a,w,'Valid downgrade explanation'),'tier_promotion_order');
  PERFORM pg_temp.tier_expect_error(format('UPDATE public.gamdir_tier_events SET note=%L WHERE user_id=%L','Tampered promotion history',w),'task_control_history_immutable');
  PERFORM pg_temp.tier_expect_error(format('INSERT INTO public.gamdir_tier_events(user_id,changed_by,from_tier,to_tier,note) VALUES(%L,%L,1,3,%L)',w,a,'Cannot skip tiers in audit'),'gamdir_tier_events_to_tier_check');
  PERFORM pg_temp.tier_expect_error(format('UPDATE public.gamdir_profiles SET tier_level=4 WHERE id=%L',w),'gamdir_profiles_tier_level_check');
  PERFORM pg_temp.tier_expect_error(format('UPDATE public.gamdir_tasks SET tier_requirement=0 WHERE id=%L',high_task),'gamdir_tasks_tier_requirement_check');
  PERFORM pg_temp.tier_expect_error(format('UPDATE public.gamdir_tasks SET tier_requirement=4 WHERE id=%L',high_task),'gamdir_tasks_tier_requirement_check');
  assignment := public.admin_assign_gamdir_task(a,high_task,w,NULL,NULL);
  SELECT count(*) INTO n FROM public.worker_get_gamdir_task_workspace(w,assignment);
  IF n<>1 THEN RAISE EXCEPTION 'Promotion did not unlock paid workspace'; END IF;
  UPDATE public.gamdir_profiles SET tier_level=2 WHERE id=w;
  SELECT count(*) INTO n FROM public.worker_get_gamdir_task_workspace(w,assignment);
  IF n<>0 THEN RAISE EXCEPTION 'Workspace failed to recheck tier'; END IF;
  SELECT count(*) INTO n FROM public.get_gamdir_worker_task_board(w) WHERE task_id=high_task;
  IF n<>0 THEN RAISE EXCEPTION 'Worker board leaked below-tier instructions'; END IF;
  PERFORM pg_temp.tier_expect_error(format('SELECT public.worker_start_gamdir_assignment(%L,%L)',w,assignment),'task_tier_required');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.worker_submit_gamdir_assignment(%L,%L,%L::jsonb,NULL,%L::jsonb)',w,assignment,'{"spans":[{"start":0,"end":4,"text":"High","label":"TEXT"}]}','[]'),'task_tier_required');
  UPDATE public.gamdir_profiles SET tier_level=3 WHERE id=w;
  PERFORM public.worker_start_gamdir_assignment(w,assignment);
  submission := public.worker_submit_gamdir_assignment(w,assignment,'{"spans":[{"start":0,"end":4,"text":"High","label":"TEXT"}]}',NULL,'[]');
  SELECT submitted_at INTO stamp FROM public.gamdir_task_submissions WHERE id=submission;
  PERFORM public.admin_reject_gamdir_task_submission_permanently(a,submission,stamp,'Permanent quality regression fixture rejection');
  PERFORM pg_temp.tier_expect_error(format('SELECT public.admin_assign_gamdir_task(%L,%L,%L,NULL,NULL)',a,high_task,w),'task_rejected_permanent');
  IF public.worker_start_gamdir_assignment(w,assignment) <> 'cancelled' THEN RAISE EXCEPTION 'Promotion bypassed permanent rejection'; END IF;
END;
$$;

DO $$
DECLARE
  w uuid := '007d6dd1-b551-423a-981a-52cb5f5afb97';
  other uuid := 'b87f833e-efd8-4a61-b664-48e0cf719f90';
  p uuid; n integer;
BEGIN
  -- Tuesday 21:00 UTC is Wednesday 00:00 Nairobi. Session timezone must not matter.
  SET LOCAL TIME ZONE 'Pacific/Honolulu';
  INSERT INTO public.gamdir_payout_methods(user_id,method_type,details) VALUES(w,'Binance Pay (USDT)','{"alg":"A256GCM","v":1,"ciphertext":"fixture-encrypted"}');
  INSERT INTO public.gamdir_payouts(user_id,amount_usd,status,request_origin,created_at,payout_method_type_snapshot)
  VALUES(w,10,'pending','worker_request','2026-12-15 21:00:00+00','Binance Pay (USDT)') RETURNING id INTO p;
  UPDATE public.gamdir_payouts SET status='rejected' WHERE id=p;
  PERFORM pg_temp.tier_expect_error(format('INSERT INTO public.gamdir_payouts(user_id,amount_usd,request_origin,created_at) VALUES(%L,1,%L,%L)',w,'worker_request','2026-12-16 20:59:59+00'),'payout_one_per_wednesday');
  PERFORM pg_temp.tier_expect_error(format('INSERT INTO public.gamdir_payouts(user_id,amount_usd,request_origin,created_at) VALUES(%L,1,%L,%L)',other,'worker_request','2026-12-15 20:59:59+00'),'payout_wednesday_only');
  PERFORM pg_temp.tier_expect_error(format('INSERT INTO public.gamdir_payouts(user_id,amount_usd,request_origin,created_at) VALUES(%L,1,%L,%L)',other,'worker_request','2026-12-16 21:00:00+00'),'payout_wednesday_only');
  PERFORM pg_temp.tier_expect_error(format('UPDATE public.gamdir_payouts SET created_at=%L WHERE id=%L','2026-12-23 00:00Z',p),'payout_request_identity_immutable');
  PERFORM pg_temp.tier_expect_error(format('UPDATE public.gamdir_payouts SET request_origin=%L WHERE id=%L','legacy',p),'payout_request_identity_immutable');
  PERFORM pg_temp.tier_expect_error(format('UPDATE public.gamdir_payouts SET user_id=%L WHERE id=%L',other,p),'payout_request_identity_immutable');
  INSERT INTO public.gamdir_payouts(user_id,amount_usd,request_origin,created_at) VALUES
    (w,1,'legacy','2026-12-16 00:00Z'),(w,1,'legacy','2026-12-16 00:00Z'),
    (w,1,'worker_request','2026-12-22 21:00Z'),(other,1,'worker_request','2026-12-16 20:59:59Z');
  -- Simulate a stale trigger snapshot: the independent unique index MUST reject.
  ALTER TABLE public.gamdir_payouts DISABLE TRIGGER gamdir_worker_payout_window;
  PERFORM pg_temp.tier_expect_error(format('INSERT INTO public.gamdir_payouts(user_id,amount_usd,request_origin,created_at) VALUES(%L,1,%L,%L)',w,'worker_request','2026-12-16 10:00Z'),'gamdir_payouts_worker_request_day_key');
  ALTER TABLE public.gamdir_payouts ENABLE TRIGGER gamdir_worker_payout_window;
  SELECT count(*) INTO n FROM public.gamdir_payouts WHERE user_id=w AND request_origin='worker_request';
  IF n<>2 THEN RAISE EXCEPTION 'Wednesday quota affected another date or erased history'; END IF;
END;
$$;
ROLLBACK;
