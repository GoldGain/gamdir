-- AI interview finale and post-review audio retention.
ALTER TABLE public.gamdir_voice_interviews
  ADD COLUMN IF NOT EXISTS final_question text,
  ADD COLUMN IF NOT EXISTS final_transcript text,
  ADD COLUMN IF NOT EXISTS final_answer text,
  ADD COLUMN IF NOT EXISTS final_audio_path text,
  ADD COLUMN IF NOT EXISTS audio_delete_after timestamptz,
  ADD COLUMN IF NOT EXISTS audio_deleted_at timestamptz;

-- The fifth scored response opens the finale; it must not submit the interview.
CREATE OR REPLACE FUNCTION public.gamdir_interview_record_answer(
  p_interview_id uuid, p_user_id uuid, p_index integer, p_question text,
  p_transcript text, p_score numeric, p_feedback text, p_audio_path text,
  p_duration_ms integer, p_next_question text, p_fallback boolean
) RETURNS TABLE(status text, next_index integer, overall_score numeric, recommendation text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_row public.gamdir_voice_interviews%ROWTYPE; v_answers jsonb; v_score numeric; v_recommendation text;
BEGIN
  SELECT * INTO v_row FROM public.gamdir_voice_interviews WHERE id=p_interview_id AND user_id=p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'interview_not_found'; END IF;
  IF v_row.status <> 'in_progress' THEN RAISE EXCEPTION 'interview_not_active'; END IF;
  IF v_row.current_index <> p_index OR p_index < 0 OR p_index > 4 THEN RAISE EXCEPTION 'interview_question_out_of_order'; END IF;
  v_answers := COALESCE(v_row.answers, '[]'::jsonb);
  IF jsonb_array_length(v_answers) <> p_index THEN RAISE EXCEPTION 'interview_question_out_of_order'; END IF;
  v_answers := v_answers || jsonb_build_object('index',p_index,'question',p_question,'transcript',p_transcript,'score',round(p_score,2),'feedback',p_feedback,'audio_path',p_audio_path,'duration_ms',p_duration_ms,'fallback',p_fallback,'created_at',now());
  IF p_index = 4 THEN
    SELECT avg((item->>'score')::numeric) INTO v_score FROM jsonb_array_elements(v_answers) item;
    v_recommendation := CASE WHEN v_score >= 40 THEN 'approve' ELSE 'reject' END;
    UPDATE public.gamdir_voice_interviews SET answers=v_answers,current_index=5,last_activity_at=now(),overall_score=round(v_score,2),recommendation=v_recommendation,summary=NULL WHERE id=p_interview_id;
    RETURN QUERY SELECT 'in_progress'::text, 5, round(v_score,2), v_recommendation;
    RETURN;
  END IF;
  UPDATE public.gamdir_voice_interviews SET answers=v_answers,current_index=p_index+1,questions=questions || jsonb_build_object('index',p_index+1,'text',p_next_question,'created_at',now()),last_activity_at=now() WHERE id=p_interview_id;
  RETURN QUERY SELECT 'in_progress'::text,p_index+1,NULL::numeric,NULL::text;
END; $$;

CREATE OR REPLACE FUNCTION public.gamdir_interview_final_context(p_interview_id uuid, p_user_id uuid)
RETURNS TABLE(status text, current_index integer, question_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_row public.gamdir_voice_interviews%ROWTYPE;
BEGIN
 SELECT * INTO v_row FROM public.gamdir_voice_interviews WHERE id=p_interview_id AND user_id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'interview_not_found'; END IF;
 IF v_row.status <> 'in_progress' OR v_row.current_index <> 5 OR jsonb_array_length(COALESCE(v_row.answers,'[]'::jsonb)) <> 5 THEN RAISE EXCEPTION 'interview_final_question_unavailable'; END IF;
 RETURN QUERY SELECT v_row.status, v_row.current_index, jsonb_array_length(v_row.answers);
END; $$;

CREATE OR REPLACE FUNCTION public.gamdir_interview_complete_final(
 p_interview_id uuid, p_user_id uuid, p_final_question text, p_final_transcript text, p_final_answer text, p_final_audio_path text
) RETURNS TABLE(status text, overall_score numeric, recommendation text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_row public.gamdir_voice_interviews%ROWTYPE; v_score numeric; v_recommendation text;
BEGIN
 SELECT * INTO v_row FROM public.gamdir_voice_interviews WHERE id=p_interview_id AND user_id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'interview_not_found'; END IF;
 IF v_row.status <> 'in_progress' OR v_row.current_index <> 5 OR jsonb_array_length(COALESCE(v_row.answers,'[]'::jsonb)) <> 5 OR v_row.final_transcript IS NOT NULL THEN RAISE EXCEPTION 'interview_final_question_already_submitted'; END IF;
 SELECT avg((item->>'score')::numeric) INTO v_score FROM jsonb_array_elements(v_row.answers) item;
 v_recommendation := CASE WHEN v_score >= 40 THEN 'approve' ELSE 'reject' END;
 UPDATE public.gamdir_voice_interviews SET final_question=p_final_question,final_transcript=p_final_transcript,final_answer=p_final_answer,final_audio_path=p_final_audio_path,status='pending_review',completed_at=now(),last_activity_at=now(),overall_score=round(v_score,2),recommendation=v_recommendation,summary='Five scored answers plus one final platform question completed.' WHERE id=p_interview_id;
 RETURN QUERY SELECT 'pending_review'::text,round(v_score,2),v_recommendation;
END; $$;

-- Admin decisions schedule deletion without removing transcript or score.
CREATE OR REPLACE FUNCTION public.gamdir_interview_review(p_interview_id uuid, p_admin_id uuid, p_decision text, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_status text; v_reason text := trim(coalesce(p_reason,''));
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.gamdir_profiles p JOIN public.gamdir_accounts a ON a.id=p.id WHERE p.id=p_admin_id AND p.role='admin' AND a.status='active') THEN RAISE EXCEPTION 'admin_required'; END IF;
 IF p_decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'interview_decision_invalid'; END IF;
 IF length(v_reason) < 12 OR length(v_reason) > 600 THEN RAISE EXCEPTION 'interview_reason_required'; END IF;
 SELECT status INTO v_status FROM public.gamdir_voice_interviews WHERE id=p_interview_id FOR UPDATE;
 IF NOT FOUND OR v_status <> 'pending_review' THEN RAISE EXCEPTION 'interview_review_not_pending'; END IF;
 UPDATE public.gamdir_voice_interviews SET status=p_decision, reviewed_by=p_admin_id, reviewed_at=clock_timestamp(), rejection_reason=CASE WHEN p_decision='rejected' THEN v_reason ELSE NULL END, audio_delete_after=clock_timestamp()+interval '24 hours', updated_at=clock_timestamp(), last_activity_at=clock_timestamp() WHERE id=p_interview_id;
END; $$;

GRANT EXECUTE ON FUNCTION public.gamdir_interview_final_context(uuid,uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.gamdir_interview_complete_final(uuid,uuid,text,text,text,text) TO authenticated, service_role;
