-- Voice lifecycle hardening. Apply only after the base Voice Training migration.
-- Reconstruct participant presence from event timestamps (not webhook arrival order),
-- and hold ending sessions until LiveKit Egress reaches a terminal state.

ALTER TABLE public.gamdir_voice_sessions
  ADD COLUMN IF NOT EXISTS egress_ended_at timestamptz,
  ADD COLUMN IF NOT EXISTS egress_status_event_at timestamptz;

ALTER TABLE public.gamdir_voice_cleanup_alerts
  DROP CONSTRAINT IF EXISTS gamdir_voice_cleanup_alerts_alert_type_check;
ALTER TABLE public.gamdir_voice_cleanup_alerts
  ADD CONSTRAINT gamdir_voice_cleanup_alerts_alert_type_check
  CHECK (alert_type IN ('cleaner_unhealthy','recording_delete_failed','room_end_failed','egress_stalled'));

CREATE TABLE IF NOT EXISTS public.gamdir_voice_participant_events (
  event_id text PRIMARY KEY REFERENCES public.gamdir_voice_webhook_events(event_id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.gamdir_voice_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('participant_joined','participant_left')),
  occurred_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS gamdir_voice_participant_events_timeline_idx
  ON public.gamdir_voice_participant_events(session_id,user_id,occurred_at,event_id);
ALTER TABLE public.gamdir_voice_participant_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_voice_participant_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_voice_participant_events TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_cleanup_healthy()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce((SELECT state.last_success_at >= clock_timestamp() - interval '3 minutes'
                     AND state.consecutive_failures = 0
                     AND state.last_error IS NULL
                     FROM public.gamdir_voice_cleanup_state AS state WHERE state.id = 1), false)
     AND NOT EXISTS (
       SELECT 1 FROM public.gamdir_voice_sessions AS session
        WHERE session.recording_path IS NOT NULL AND session.recording_deleted_at IS NULL
          AND session.egress_status IN ('complete','failed')
          AND session.recording_delete_after <= clock_timestamp()
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.gamdir_voice_cleanup_alerts AS alert
        WHERE alert.resolved_at IS NULL
          AND alert.alert_type IN ('recording_delete_failed','room_end_failed','egress_stalled')
     );
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_cleanup_healthy() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_cleanup_healthy() TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_recalculate_presence(p_session_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_session public.gamdir_voice_sessions%ROWTYPE;
  v_user_id uuid;
  v_seconds integer;
  v_last_type text;
  v_last_at timestamptz;
  v_first_join timestamptz;
  v_overlap timestamptz;
BEGIN
  SELECT * INTO v_session FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  FOR v_user_id IN
    SELECT v_session.host_user_id UNION ALL SELECT v_session.guest_user_id
  LOOP
    WITH ordered AS (
      SELECT event_id,event_type,occurred_at,
             CASE WHEN event_type='participant_joined' THEN 0 ELSE 1 END AS tie_rank,
             lag(event_type) OVER (
               ORDER BY occurred_at,CASE WHEN event_type='participant_joined' THEN 0 ELSE 1 END,event_id
             ) AS previous_type
        FROM public.gamdir_voice_participant_events
       WHERE session_id=p_session_id AND user_id=v_user_id
    ), transitions AS (
      SELECT * FROM ordered WHERE event_type IS DISTINCT FROM previous_type
    ), paired AS (
      SELECT event_type,occurred_at,tie_rank,event_id,
             lead(event_type) OVER (ORDER BY occurred_at,tie_rank,event_id) AS next_type,
             lead(occurred_at) OVER (ORDER BY occurred_at,tie_rank,event_id) AS next_at
        FROM transitions
    )
    SELECT least(600,coalesce(sum(
             CASE WHEN event_type='participant_joined' AND next_type='participant_left'
                  THEN greatest(0,least(600,floor(extract(epoch FROM (next_at-occurred_at)))::integer))
                  ELSE 0 END
           ),0))::integer,
           (array_agg(event_type ORDER BY occurred_at DESC,tie_rank DESC,event_id DESC))[1],
           (array_agg(occurred_at ORDER BY occurred_at DESC,tie_rank DESC,event_id DESC))[1],
           min(occurred_at) FILTER (WHERE event_type='participant_joined')
      INTO v_seconds,v_last_type,v_last_at,v_first_join
      FROM paired;

    IF v_user_id=v_session.host_user_id THEN
      UPDATE public.gamdir_voice_sessions
         SET host_connected_seconds=coalesce(v_seconds,0),
             host_connected_since=CASE WHEN v_last_type='participant_joined' THEN v_last_at ELSE NULL END,
             host_joined_at=v_first_join
       WHERE id=p_session_id;
    ELSE
      UPDATE public.gamdir_voice_sessions
         SET guest_connected_seconds=coalesce(v_seconds,0),
             guest_connected_since=CASE WHEN v_last_type='participant_joined' THEN v_last_at ELSE NULL END,
             guest_joined_at=v_first_join
       WHERE id=p_session_id;
    END IF;
  END LOOP;

  WITH ordered AS (
    SELECT event_id,user_id,event_type,occurred_at,
           CASE WHEN event_type='participant_joined' THEN 0 ELSE 1 END AS tie_rank,
           lag(event_type) OVER (
             PARTITION BY user_id
             ORDER BY occurred_at,CASE WHEN event_type='participant_joined' THEN 0 ELSE 1 END,event_id
           ) AS previous_type
      FROM public.gamdir_voice_participant_events
     WHERE session_id=p_session_id
  ), transitions AS (
    SELECT * FROM ordered WHERE event_type IS DISTINCT FROM previous_type
  ), intervals AS (
    SELECT user_id,event_type,occurred_at,
           lead(event_type) OVER (PARTITION BY user_id ORDER BY occurred_at,tie_rank,event_id) AS next_type,
           lead(occurred_at) OVER (PARTITION BY user_id ORDER BY occurred_at,tie_rank,event_id) AS next_at
      FROM transitions
  )
  SELECT min(greatest(host.occurred_at,guest.occurred_at))
    INTO v_overlap
    FROM intervals AS host
    JOIN intervals AS guest ON guest.user_id=v_session.guest_user_id
   WHERE host.user_id=v_session.host_user_id
     AND host.event_type='participant_joined'
     AND guest.event_type='participant_joined'
     AND least(coalesce(host.next_at,'infinity'::timestamptz),coalesce(guest.next_at,'infinity'::timestamptz))
         > greatest(host.occurred_at,guest.occurred_at);

  IF v_overlap IS NOT NULL THEN
    UPDATE public.gamdir_voice_sessions
       SET started_at=least(coalesce(started_at,v_overlap),v_overlap),
           deadline_at=least(coalesce(deadline_at,v_overlap+interval '10 minutes'),v_overlap+interval '10 minutes'),
           updated_at=clock_timestamp()
     WHERE id=p_session_id;
  END IF;
  RETURN v_overlap;
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_recalculate_presence(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_recalculate_presence(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_apply_webhook(
  p_event_id text,p_event_type text,p_room_name text,p_participant_user_id uuid DEFAULT NULL,
  p_egress_id text DEFAULT NULL,p_egress_complete boolean DEFAULT NULL,p_occurred_at timestamptz DEFAULT clock_timestamp()
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_session public.gamdir_voice_sessions%ROWTYPE;
  v_now timestamptz:=coalesce(p_occurred_at,clock_timestamp());
BEGIN
  IF nullif(trim(p_event_id),'') IS NULL OR length(p_event_id)>240
     OR p_event_type NOT IN ('participant_joined','participant_left','room_finished','egress_started','egress_ended')
  THEN RAISE EXCEPTION 'voice_webhook_invalid' USING ERRCODE='22023'; END IF;

  INSERT INTO public.gamdir_voice_webhook_events(event_id,event_type)
  VALUES(p_event_id,p_event_type) ON CONFLICT(event_id) DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT * INTO v_session FROM public.gamdir_voice_sessions WHERE room_name=p_room_name FOR UPDATE;
  IF NOT FOUND THEN RETURN true; END IF;

  IF p_event_type IN ('participant_joined','participant_left')
     AND p_participant_user_id IN (v_session.host_user_id,v_session.guest_user_id)
     AND v_session.status IN ('active','ending')
  THEN
    INSERT INTO public.gamdir_voice_participant_events(event_id,session_id,user_id,event_type,occurred_at)
    VALUES(p_event_id,v_session.id,p_participant_user_id,p_event_type,v_now);
    PERFORM public.gamdir_voice_recalculate_presence(v_session.id);
  ELSIF p_event_type='room_finished' THEN
    UPDATE public.gamdir_voice_sessions
       SET ended_at=coalesce(ended_at,v_now),
           status=CASE WHEN status IN ('starting','active','ending') THEN 'ending' ELSE status END,
           updated_at=clock_timestamp()
     WHERE id=v_session.id;
  ELSIF p_event_type='egress_started' THEN
    UPDATE public.gamdir_voice_sessions
       SET egress_id=coalesce(p_egress_id,egress_id),
           egress_status='active',egress_status_event_at=v_now,
           updated_at=clock_timestamp()
     WHERE id=v_session.id AND egress_ended_at IS NULL
       AND (egress_status_event_at IS NULL OR v_now>egress_status_event_at);
  ELSIF p_event_type='egress_ended' THEN
    UPDATE public.gamdir_voice_sessions
       SET egress_id=coalesce(p_egress_id,egress_id),
           egress_status=CASE WHEN p_egress_complete THEN 'complete' ELSE 'failed' END,
           egress_status_event_at=v_now,
           egress_ended_at=v_now,
           recording_delete_after=greatest(coalesce(recording_delete_after,v_now+interval '1 hour'),v_now+interval '1 hour'),
           updated_at=clock_timestamp()
     WHERE id=v_session.id
       AND (egress_status_event_at IS NULL OR v_now>=egress_status_event_at);
    IF FOUND THEN
      UPDATE public.gamdir_voice_cleanup_alerts SET resolved_at=clock_timestamp()
       WHERE alert_type='egress_stalled' AND session_id=v_session.id AND resolved_at IS NULL;
    END IF;
  END IF;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_apply_webhook(text,text,text,uuid,text,boolean,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_apply_webhook(text,text,text,uuid,text,boolean,timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_alert_egress_stalled(p_session_id uuid,p_detail text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_status text; v_egress_status text; v_egress_ended_at timestamptz;
BEGIN
  SELECT status,egress_status,egress_ended_at INTO v_status,v_egress_status,v_egress_ended_at
    FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR v_status NOT IN ('starting','ending')
     OR (v_egress_status IN ('complete','failed') AND v_egress_ended_at IS NOT NULL)
  THEN RETURN false; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.gamdir_voice_cleanup_alerts
     WHERE alert_type='egress_stalled' AND session_id=p_session_id AND resolved_at IS NULL
  ) THEN
    INSERT INTO public.gamdir_voice_cleanup_alerts(alert_type,session_id,detail)
    VALUES('egress_stalled',p_session_id,left(coalesce(nullif(trim(p_detail),''),'Egress has not reached terminal state.'),1000));
  END IF;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_alert_egress_stalled(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_alert_egress_stalled(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_finalize_ending(p_session_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v public.gamdir_voice_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR v.status<>'ending' OR v.ended_at IS NULL
     OR v.egress_status NOT IN ('complete','failed') OR v.egress_ended_at IS NULL
     OR v.egress_ended_at>clock_timestamp()-interval '5 minutes'
  THEN RETURN false; END IF;

  IF v.egress_status='complete'
     AND v.recording_path IS NOT NULL
     AND v.deadline_at IS NOT NULL AND v.ended_at>=v.deadline_at
     AND least(600,v.host_connected_seconds + CASE WHEN v.host_connected_since IS NOT NULL
       THEN greatest(0,floor(extract(epoch FROM (least(v.egress_ended_at,v.deadline_at)-v.host_connected_since)))::integer) ELSE 0 END)>=600
     AND least(600,v.guest_connected_seconds + CASE WHEN v.guest_connected_since IS NOT NULL
       THEN greatest(0,floor(extract(epoch FROM (least(v.egress_ended_at,v.deadline_at)-v.guest_connected_since)))::integer) ELSE 0 END)>=600
  THEN
    UPDATE public.gamdir_voice_sessions
       SET status='pending_review',recording_delete_after=v.egress_ended_at+interval '1 hour',updated_at=clock_timestamp()
     WHERE id=p_session_id;
    INSERT INTO public.gamdir_voice_credits(session_id,user_id,amount_usd,status)
      VALUES(p_session_id,v.host_user_id,0.25,'pending'),(p_session_id,v.guest_user_id,0.25,'pending')
      ON CONFLICT(session_id,user_id) DO NOTHING;
  ELSE
    UPDATE public.gamdir_voice_sessions
       SET status='incomplete',
           recording_delete_after=CASE WHEN recording_path IS NOT NULL THEN v.egress_ended_at+interval '1 hour' ELSE NULL END,
           updated_at=clock_timestamp()
     WHERE id=p_session_id;
  END IF;

  DELETE FROM public.gamdir_voice_participant_claims WHERE session_id=p_session_id;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_finalize_ending(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_finalize_ending(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_expire_invite(p_session_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v public.gamdir_voice_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR v.status NOT IN ('invited','accepted','consenting') OR v.invite_expires_at>clock_timestamp() THEN RETURN false; END IF;
  UPDATE public.gamdir_voice_sessions SET status='expired',updated_at=clock_timestamp() WHERE id=p_session_id;
  DELETE FROM public.gamdir_voice_participant_claims WHERE session_id=p_session_id;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_expire_invite(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_expire_invite(uuid) TO service_role;


CREATE OR REPLACE FUNCTION public.gamdir_voice_abort_started_egress(
  p_session_id uuid,p_egress_id text,p_stopped boolean,p_reason text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_count integer;
BEGIN
  IF nullif(trim(p_egress_id),'') IS NULL THEN RAISE EXCEPTION 'voice_egress_id_required' USING ERRCODE='22023'; END IF;
  UPDATE public.gamdir_voice_sessions
     SET status='ending',ended_at=coalesce(ended_at,clock_timestamp()),
         egress_id=p_egress_id,
         egress_status=CASE WHEN p_stopped THEN 'failed' ELSE 'active' END,
         egress_status_event_at=CASE WHEN p_stopped THEN clock_timestamp() ELSE egress_status_event_at END,
         egress_ended_at=CASE WHEN p_stopped THEN clock_timestamp() ELSE egress_ended_at END,
         recording_delete_after=CASE WHEN p_stopped THEN clock_timestamp()+interval '1 hour' ELSE recording_delete_after END,
         cleanup_last_error=left(coalesce(p_reason,'room start failed'),1000),updated_at=clock_timestamp()
   WHERE id=p_session_id AND status IN ('starting','active','ending') AND egress_ended_at IS NULL;
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN v_count=1;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_abort_started_egress(uuid,text,boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_abort_started_egress(uuid,text,boolean,text) TO service_role;
