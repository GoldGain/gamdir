-- Voice Conversation Training: additive data model and guarded service-role RPCs.
-- Recording/session creation fails closed until a cleaner heartbeat is established.

CREATE TABLE IF NOT EXISTS public.gamdir_voice_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  guest_user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  room_name text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','accepted','consenting','declined','starting','active','ending','pending_review','approved','rejected','incomplete','expired')),
  invite_expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '24 hours'),
  accepted_at timestamptz,
  host_consented_at timestamptz,
  guest_consented_at timestamptz,
  starting_at timestamptz,
  join_by_at timestamptz,
  host_joined_at timestamptz,
  guest_joined_at timestamptz,
  host_connected_since timestamptz,
  guest_connected_since timestamptz,
  host_connected_seconds integer NOT NULL DEFAULT 0 CHECK (host_connected_seconds >= 0),
  guest_connected_seconds integer NOT NULL DEFAULT 0 CHECK (guest_connected_seconds >= 0),
  started_at timestamptz,
  deadline_at timestamptz,
  ended_at timestamptz,
  egress_id text,
  egress_status text NOT NULL DEFAULT 'not_started' CHECK (egress_status IN ('not_started','starting','active','complete','failed')),
  recording_bucket text NOT NULL DEFAULT 'gamdir-voice-recordings',
  recording_path text,
  recording_delete_after timestamptz,
  recording_deleted_at timestamptz,
  cleanup_attempts integer NOT NULL DEFAULT 0 CHECK (cleanup_attempts >= 0),
  cleanup_next_attempt_at timestamptz,
  cleanup_last_error text,
  reviewed_by uuid REFERENCES public.gamdir_accounts(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  reviewer_note text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (host_user_id <> guest_user_id),
  CHECK (deadline_at IS NULL OR started_at IS NOT NULL),
  CHECK (recording_deleted_at IS NULL OR recording_path IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS gamdir_voice_sessions_host_created_idx ON public.gamdir_voice_sessions(host_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_voice_sessions_guest_created_idx ON public.gamdir_voice_sessions(guest_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS gamdir_voice_sessions_status_deadline_idx ON public.gamdir_voice_sessions(status, deadline_at);
CREATE INDEX IF NOT EXISTS gamdir_voice_sessions_cleanup_idx ON public.gamdir_voice_sessions(recording_delete_after, cleanup_next_attempt_at) WHERE recording_path IS NOT NULL AND recording_deleted_at IS NULL;
ALTER TABLE public.gamdir_voice_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_voice_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_voice_sessions TO service_role;

CREATE TABLE IF NOT EXISTS public.gamdir_voice_participant_claims (
  user_id uuid PRIMARY KEY REFERENCES public.gamdir_accounts(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.gamdir_voice_sessions(id) ON DELETE CASCADE,
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (session_id, user_id)
);
ALTER TABLE public.gamdir_voice_participant_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_voice_participant_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_voice_participant_claims TO service_role;

CREATE TABLE IF NOT EXISTS public.gamdir_voice_credits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.gamdir_voice_sessions(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.gamdir_accounts(id) ON DELETE RESTRICT,
  amount_usd numeric(6,2) NOT NULL DEFAULT 0.25 CHECK (amount_usd = 0.25),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','credited','rejected','expired')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  credited_at timestamptz,
  UNIQUE (session_id, user_id)
);
CREATE INDEX IF NOT EXISTS gamdir_voice_credits_user_status_idx ON public.gamdir_voice_credits(user_id, status, created_at DESC);
ALTER TABLE public.gamdir_voice_credits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_voice_credits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_voice_credits TO service_role;

CREATE TABLE IF NOT EXISTS public.gamdir_voice_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.gamdir_voice_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_voice_webhook_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_voice_webhook_events TO service_role;

CREATE TABLE IF NOT EXISTS public.gamdir_voice_cleanup_state (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_started_at timestamptz,
  last_success_at timestamptz,
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO public.gamdir_voice_cleanup_state(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.gamdir_voice_cleanup_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_voice_cleanup_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_voice_cleanup_state TO service_role;

CREATE TABLE IF NOT EXISTS public.gamdir_voice_cleanup_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_type text NOT NULL CHECK (alert_type IN ('cleaner_unhealthy','recording_delete_failed','room_end_failed','egress_stalled')),
  session_id uuid REFERENCES public.gamdir_voice_sessions(id) ON DELETE SET NULL,
  detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS gamdir_voice_cleanup_alerts_open_idx ON public.gamdir_voice_cleanup_alerts(created_at DESC) WHERE resolved_at IS NULL;
ALTER TABLE public.gamdir_voice_cleanup_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gamdir_voice_cleanup_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gamdir_voice_cleanup_alerts TO service_role;

-- Private bucket only; file reads/writes are mediated by server-issued signed URLs.
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('gamdir-voice-recordings', 'gamdir-voice-recordings', false, 52428800, ARRAY['audio/ogg','audio/opus','application/ogg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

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

CREATE OR REPLACE FUNCTION public.gamdir_voice_user_eligible(p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.gamdir_accounts AS account
    JOIN public.gamdir_profiles AS profile ON profile.id = account.id
    WHERE account.id = p_user_id AND account.status = 'active'
      AND account.email_verified_at IS NOT NULL AND profile.role = 'worker'
      AND coalesce(profile.tier_level, 0) >= 1
      AND public.gamdir_qualification_is_complete(account.id)
  );
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_user_eligible(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_user_eligible(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_create_invite(p_host_user_id uuid, p_guest_user_id uuid)
RETURNS TABLE(session_id uuid, room_name text, invite_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE v_id uuid := gen_random_uuid(); v_room text := 'gamdir-voice-' || gen_random_uuid()::text; v_exp timestamptz := clock_timestamp() + interval '24 hours';
BEGIN
  IF p_host_user_id IS NULL OR p_guest_user_id IS NULL OR p_host_user_id = p_guest_user_id THEN RAISE EXCEPTION 'voice_invite_invalid' USING ERRCODE='22023'; END IF;
  IF NOT public.gamdir_voice_cleanup_healthy() THEN RAISE EXCEPTION 'voice_cleanup_unhealthy' USING ERRCODE='55000'; END IF;
  IF NOT public.gamdir_voice_user_eligible(p_host_user_id) THEN RAISE EXCEPTION 'voice_host_not_qualified' USING ERRCODE='42501'; END IF;
  IF NOT public.gamdir_voice_user_eligible(p_guest_user_id) THEN RAISE EXCEPTION 'voice_guest_not_qualified' USING ERRCODE='42501'; END IF;
  INSERT INTO public.gamdir_voice_sessions(id,host_user_id,guest_user_id,room_name,invite_expires_at)
  VALUES(v_id,p_host_user_id,p_guest_user_id,v_room,v_exp);
  INSERT INTO public.gamdir_voice_participant_claims(user_id,session_id) VALUES(p_host_user_id,v_id);
  RETURN QUERY SELECT v_id,v_room,v_exp;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'voice_participant_busy' USING ERRCODE='23505';
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_create_invite(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_create_invite(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_accept_invite(p_session_id uuid,p_guest_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.gamdir_voice_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v_session FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR v_session.guest_user_id <> p_guest_user_id THEN RAISE EXCEPTION 'voice_invite_not_found' USING ERRCODE='P0002'; END IF;
  IF v_session.status <> 'invited' OR v_session.invite_expires_at <= clock_timestamp() THEN RAISE EXCEPTION 'voice_invite_replayed_or_expired' USING ERRCODE='P0001'; END IF;
  IF NOT public.gamdir_voice_cleanup_healthy() THEN RAISE EXCEPTION 'voice_cleanup_unhealthy' USING ERRCODE='55000'; END IF;
  IF NOT public.gamdir_voice_user_eligible(p_guest_user_id) OR NOT public.gamdir_voice_user_eligible(v_session.host_user_id) THEN RAISE EXCEPTION 'voice_participant_not_qualified' USING ERRCODE='42501'; END IF;
  INSERT INTO public.gamdir_voice_participant_claims(user_id,session_id) VALUES(p_guest_user_id,p_session_id);
  UPDATE public.gamdir_voice_sessions SET status='accepted',accepted_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=p_session_id;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'voice_participant_busy' USING ERRCODE='23505';
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_accept_invite(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_accept_invite(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_consent(p_session_id uuid,p_user_id uuid,p_consent boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.gamdir_voice_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v_session FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR p_user_id NOT IN(v_session.host_user_id,v_session.guest_user_id) THEN RAISE EXCEPTION 'voice_session_not_found' USING ERRCODE='P0002'; END IF;
  IF v_session.status NOT IN ('accepted','consenting') THEN RAISE EXCEPTION 'voice_consent_state_invalid' USING ERRCODE='P0001'; END IF;
  IF p_consent IS DISTINCT FROM true THEN
    UPDATE public.gamdir_voice_sessions SET status='declined',updated_at=clock_timestamp() WHERE id=p_session_id;
    DELETE FROM public.gamdir_voice_participant_claims WHERE session_id=p_session_id;
    RETURN;
  END IF;
  IF p_user_id=v_session.host_user_id THEN
    UPDATE public.gamdir_voice_sessions SET host_consented_at=coalesce(host_consented_at,clock_timestamp()),status='consenting',updated_at=clock_timestamp() WHERE id=p_session_id;
  ELSE
    UPDATE public.gamdir_voice_sessions SET guest_consented_at=coalesce(guest_consented_at,clock_timestamp()),status='consenting',updated_at=clock_timestamp() WHERE id=p_session_id;
  END IF;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_consent(uuid,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_consent(uuid,uuid,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_begin(p_session_id uuid,p_host_user_id uuid)
RETURNS TABLE(room_name text,recording_path text,join_by_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.gamdir_voice_sessions%ROWTYPE; v_path text;
BEGIN
  IF NOT public.gamdir_voice_cleanup_healthy() THEN RAISE EXCEPTION 'voice_cleanup_unhealthy' USING ERRCODE='55000'; END IF;
  SELECT * INTO v_session FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR v_session.host_user_id<>p_host_user_id THEN RAISE EXCEPTION 'voice_session_not_found' USING ERRCODE='P0002'; END IF;
  IF v_session.status<>'consenting' OR v_session.host_consented_at IS NULL OR v_session.guest_consented_at IS NULL THEN RAISE EXCEPTION 'voice_dual_consent_required' USING ERRCODE='42501'; END IF;
  IF NOT public.gamdir_voice_user_eligible(v_session.host_user_id) OR NOT public.gamdir_voice_user_eligible(v_session.guest_user_id) THEN RAISE EXCEPTION 'voice_participant_not_qualified' USING ERRCODE='42501'; END IF;
  IF v_session.invite_expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'voice_invite_expired' USING ERRCODE='P0001'; END IF;
  v_path := 'voice/' || p_session_id::text || '/conversation.ogg';
  UPDATE public.gamdir_voice_sessions SET status='starting',starting_at=clock_timestamp(),join_by_at=clock_timestamp()+interval '5 minutes',egress_status='starting',recording_path=v_path,updated_at=clock_timestamp() WHERE id=p_session_id;
  RETURN QUERY SELECT v_session.room_name,v_path,clock_timestamp()+interval '5 minutes';
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_begin(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_begin(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_mark_room_started(p_session_id uuid,p_egress_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.gamdir_voice_sessions SET status='active',egress_id=p_egress_id,egress_status='active',updated_at=clock_timestamp()
   WHERE id=p_session_id AND status='starting' AND host_consented_at IS NOT NULL AND guest_consented_at IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice_start_state_changed' USING ERRCODE='P0001'; END IF;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_mark_room_started(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_mark_room_started(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_cancel_start(p_session_id uuid,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_egress_status text; v_egress_ended_at timestamptz;
BEGIN
  -- Serialize with signed Egress webhooks before deciding whether the outcome is still unknown.
  SELECT egress_status,egress_ended_at INTO v_egress_status,v_egress_ended_at
    FROM public.gamdir_voice_sessions WHERE id=p_session_id AND status='starting' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.gamdir_voice_sessions
     SET status='ending',ended_at=coalesce(ended_at,clock_timestamp()),
         cleanup_last_error=left(coalesce(p_reason,'start outcome unknown'),500),updated_at=clock_timestamp()
   WHERE id=p_session_id AND status='starting';
  -- Do not claim a terminal state or release participant claims without Egress evidence.
  IF v_egress_status NOT IN ('complete','failed') OR v_egress_ended_at IS NULL THEN
    INSERT INTO public.gamdir_voice_cleanup_alerts(alert_type,session_id,detail)
    VALUES('egress_stalled',p_session_id,'LiveKit Egress startup outcome is unknown. Preserve the recording and keep new sessions blocked until a signed terminal Egress event arrives.');
  END IF;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_cancel_start(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_cancel_start(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_session_for_user(p_session_id uuid,p_user_id uuid)
RETURNS TABLE(id uuid,room_name text,status text,host_user_id uuid,guest_user_id uuid,host_consented boolean,guest_consented boolean,host_joined boolean,guest_joined boolean,started_at timestamptz,deadline_at timestamptz,recording_deleted boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.id,s.room_name,s.status,s.host_user_id,s.guest_user_id,s.host_consented_at IS NOT NULL,s.guest_consented_at IS NOT NULL,s.host_connected_since IS NOT NULL,s.guest_connected_since IS NOT NULL,s.started_at,s.deadline_at,s.recording_deleted_at IS NOT NULL
  FROM public.gamdir_voice_sessions s WHERE s.id=p_session_id AND p_user_id IN(s.host_user_id,s.guest_user_id);
$$;
REVOKE ALL ON FUNCTION public.gamdir_voice_session_for_user(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_session_for_user(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_apply_webhook(
  p_event_id text,p_event_type text,p_room_name text,p_participant_user_id uuid DEFAULT NULL,
  p_egress_id text DEFAULT NULL,p_egress_complete boolean DEFAULT NULL,p_occurred_at timestamptz DEFAULT clock_timestamp()
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_session public.gamdir_voice_sessions%ROWTYPE; v_now timestamptz:=coalesce(p_occurred_at,clock_timestamp()); v_elapsed integer;
BEGIN
  IF nullif(trim(p_event_id),'') IS NULL OR length(p_event_id)>240 OR p_event_type NOT IN ('participant_joined','participant_left','room_finished','egress_started','egress_ended') THEN RAISE EXCEPTION 'voice_webhook_invalid' USING ERRCODE='22023'; END IF;
  INSERT INTO public.gamdir_voice_webhook_events(event_id,event_type) VALUES(p_event_id,p_event_type) ON CONFLICT(event_id) DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO v_session FROM public.gamdir_voice_sessions WHERE room_name=p_room_name FOR UPDATE;
  IF NOT FOUND THEN RETURN true; END IF;
  IF p_event_type='participant_joined' AND p_participant_user_id IN(v_session.host_user_id,v_session.guest_user_id) AND v_session.status='active' THEN
    IF p_participant_user_id=v_session.host_user_id THEN
      UPDATE public.gamdir_voice_sessions SET host_joined_at=coalesce(host_joined_at,v_now),host_connected_since=coalesce(host_connected_since,v_now),updated_at=v_now WHERE id=v_session.id;
    ELSE
      UPDATE public.gamdir_voice_sessions SET guest_joined_at=coalesce(guest_joined_at,v_now),guest_connected_since=coalesce(guest_connected_since,v_now),updated_at=v_now WHERE id=v_session.id;
    END IF;
    UPDATE public.gamdir_voice_sessions SET started_at=coalesce(started_at,v_now),deadline_at=coalesce(deadline_at,v_now+interval '10 minutes'),updated_at=v_now
     WHERE id=v_session.id AND host_connected_since IS NOT NULL AND guest_connected_since IS NOT NULL AND started_at IS NULL;
  ELSIF p_event_type='participant_left' AND p_participant_user_id IN(v_session.host_user_id,v_session.guest_user_id) THEN
    IF p_participant_user_id=v_session.host_user_id AND v_session.host_connected_since IS NOT NULL THEN
      v_elapsed:=greatest(0,least(3600,floor(extract(epoch FROM(v_now-v_session.host_connected_since)))::integer));
      UPDATE public.gamdir_voice_sessions SET host_connected_seconds=host_connected_seconds+v_elapsed,host_connected_since=NULL,updated_at=v_now WHERE id=v_session.id;
    ELSIF p_participant_user_id=v_session.guest_user_id AND v_session.guest_connected_since IS NOT NULL THEN
      v_elapsed:=greatest(0,least(3600,floor(extract(epoch FROM(v_now-v_session.guest_connected_since)))::integer));
      UPDATE public.gamdir_voice_sessions SET guest_connected_seconds=guest_connected_seconds+v_elapsed,guest_connected_since=NULL,updated_at=v_now WHERE id=v_session.id;
    END IF;
  ELSIF p_event_type='room_finished' THEN
    UPDATE public.gamdir_voice_sessions SET ended_at=coalesce(ended_at,v_now),status=CASE WHEN status IN('starting','active','ending') THEN 'ending' ELSE status END,updated_at=v_now WHERE id=v_session.id;
  ELSIF p_event_type='egress_started' THEN
    UPDATE public.gamdir_voice_sessions SET egress_id=coalesce(p_egress_id,egress_id),egress_status='active',updated_at=v_now WHERE id=v_session.id;
  ELSIF p_event_type='egress_ended' THEN
    UPDATE public.gamdir_voice_sessions SET egress_id=coalesce(p_egress_id,egress_id),egress_status=CASE WHEN p_egress_complete THEN 'complete' ELSE 'failed' END,recording_delete_after=coalesce(recording_delete_after,coalesce(ended_at,v_now)+interval '1 hour'),updated_at=v_now WHERE id=v_session.id;
  END IF;
  UPDATE public.gamdir_voice_sessions SET ended_at=coalesce(ended_at,v_now),recording_delete_after=coalesce(recording_delete_after,v_now+interval '1 hour'),status='pending_review',updated_at=v_now
   WHERE id=v_session.id AND status IN('ending','active') AND egress_status='complete' AND recording_path IS NOT NULL
     AND deadline_at IS NOT NULL AND v_now>=deadline_at AND host_connected_seconds + CASE WHEN host_connected_since IS NOT NULL THEN greatest(0,floor(extract(epoch FROM(v_now-host_connected_since)))::integer) ELSE 0 END >=600
     AND guest_connected_seconds + CASE WHEN guest_connected_since IS NOT NULL THEN greatest(0,floor(extract(epoch FROM(v_now-guest_connected_since)))::integer) ELSE 0 END >=600;
  IF FOUND THEN
    INSERT INTO public.gamdir_voice_credits(session_id,user_id,amount_usd,status)
      VALUES(v_session.id,v_session.host_user_id,0.25,'pending'),(v_session.id,v_session.guest_user_id,0.25,'pending') ON CONFLICT(session_id,user_id) DO NOTHING;
    DELETE FROM public.gamdir_voice_participant_claims WHERE session_id=v_session.id;
  END IF;
  -- Leave a short grace window for delayed participant-left webhook deliveries;
  -- then close incomplete/failed sessions and release their participant claims.
  UPDATE public.gamdir_voice_sessions SET status='incomplete',updated_at=v_now
   WHERE id=v_session.id AND status='ending' AND ended_at<=v_now-interval '2 minutes'
     AND (egress_status='failed' OR (egress_status='complete' AND NOT (
       deadline_at IS NOT NULL AND ended_at>=deadline_at
       AND host_connected_seconds + CASE WHEN host_connected_since IS NOT NULL THEN greatest(0,floor(extract(epoch FROM(v_now-host_connected_since)))::integer) ELSE 0 END >=600
       AND guest_connected_seconds + CASE WHEN guest_connected_since IS NOT NULL THEN greatest(0,floor(extract(epoch FROM(v_now-guest_connected_since)))::integer) ELSE 0 END >=600
     )));
  IF FOUND THEN DELETE FROM public.gamdir_voice_participant_claims WHERE session_id=v_session.id; END IF;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_apply_webhook(text,text,text,uuid,text,boolean,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_apply_webhook(text,text,text,uuid,text,boolean,timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_request_end(p_session_id uuid,p_user_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v public.gamdir_voice_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR p_user_id NOT IN(v.host_user_id,v.guest_user_id) THEN RAISE EXCEPTION 'voice_session_not_found' USING ERRCODE='P0002'; END IF;
  IF v.status='ending' THEN RETURN v.room_name; END IF;
  IF v.status<>'active' OR v.deadline_at IS NULL OR clock_timestamp()<v.deadline_at THEN RAISE EXCEPTION 'voice_session_not_due' USING ERRCODE='P0001'; END IF;
  UPDATE public.gamdir_voice_sessions SET status='ending',updated_at=clock_timestamp() WHERE id=p_session_id;
  RETURN v.room_name;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_request_end(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_request_end(uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_review(p_session_id uuid,p_admin_id uuid,p_decision text,p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_status text; v_deadline timestamptz; v_credit record; v_count integer:=0; v_now timestamptz:=clock_timestamp(); v_note text:=trim(coalesce(p_note,''));
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.gamdir_profiles WHERE id=p_admin_id AND role='admin') THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
  IF p_decision NOT IN('approved','rejected') OR length(v_note)<12 OR length(v_note)>600 THEN RAISE EXCEPTION 'voice_review_invalid' USING ERRCODE='22023'; END IF;
  SELECT status,recording_delete_after INTO v_status,v_deadline FROM public.gamdir_voice_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR v_status<>'pending_review' THEN RAISE EXCEPTION 'voice_review_not_pending' USING ERRCODE='P0001'; END IF;
  IF v_deadline IS NULL OR v_deadline<=v_now OR EXISTS(SELECT 1 FROM public.gamdir_voice_sessions WHERE id=p_session_id AND recording_deleted_at IS NOT NULL) THEN RAISE EXCEPTION 'voice_recording_expired' USING ERRCODE='P0001'; END IF;
  IF p_decision='approved' AND (SELECT count(*) FROM public.gamdir_voice_credits WHERE session_id=p_session_id AND status='pending')<>2 THEN RAISE EXCEPTION 'voice_credit_ledger_incomplete' USING ERRCODE='55000'; END IF;
  UPDATE public.gamdir_voice_sessions SET status=p_decision,reviewed_by=p_admin_id,reviewed_at=v_now,reviewer_note=v_note,updated_at=v_now WHERE id=p_session_id;
  IF p_decision='approved' THEN
    FOR v_credit IN UPDATE public.gamdir_voice_credits SET status='credited',credited_at=v_now WHERE session_id=p_session_id AND status='pending' RETURNING user_id,amount_usd LOOP
      UPDATE public.gamdir_profiles SET wallet_balance_usd=coalesce(wallet_balance_usd,0)+v_credit.amount_usd WHERE id=v_credit.user_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'voice_credit_profile_missing' USING ERRCODE='55000'; END IF;
      v_count:=v_count+1;
    END LOOP;
    IF v_count<>2 THEN RAISE EXCEPTION 'voice_credit_ledger_incomplete' USING ERRCODE='55000'; END IF;
  ELSE
    UPDATE public.gamdir_voice_credits SET status='rejected' WHERE session_id=p_session_id AND status='pending';
  END IF;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_review(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_review(uuid,uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_mark_recording_deleted(p_session_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.gamdir_voice_sessions SET recording_deleted_at=clock_timestamp(),cleanup_last_error=NULL,cleanup_next_attempt_at=NULL,updated_at=clock_timestamp() WHERE id=p_session_id AND recording_path IS NOT NULL AND recording_deleted_at IS NULL;
  UPDATE public.gamdir_voice_credits SET status='expired' WHERE session_id=p_session_id AND status='pending';
  UPDATE public.gamdir_voice_sessions SET status='expired',updated_at=clock_timestamp() WHERE id=p_session_id AND status='pending_review' AND (SELECT count(*) FROM public.gamdir_voice_credits WHERE session_id=p_session_id AND status='pending')=0;
  UPDATE public.gamdir_voice_cleanup_alerts SET resolved_at=clock_timestamp() WHERE session_id=p_session_id AND resolved_at IS NULL;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_mark_recording_deleted(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_mark_recording_deleted(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_record_cleanup_failure(p_session_id uuid,p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_attempts integer;
BEGIN
  UPDATE public.gamdir_voice_sessions SET cleanup_attempts=cleanup_attempts+1,cleanup_last_error=left(coalesce(p_error,'deletion failed'),1000),cleanup_next_attempt_at=clock_timestamp()+make_interval(secs=>least(3600,60*power(2,least(cleanup_attempts,5))::integer)),updated_at=clock_timestamp() WHERE id=p_session_id RETURNING cleanup_attempts INTO v_attempts;
  IF v_attempts=1 OR v_attempts%5=0 THEN
    INSERT INTO public.gamdir_voice_cleanup_alerts(alert_type,session_id,detail) VALUES('recording_delete_failed',p_session_id,left(coalesce(p_error,'deletion failed'),1000));
  END IF;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_record_cleanup_failure(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_record_cleanup_failure(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_record_worker_heartbeat(p_success boolean,p_error text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.gamdir_voice_cleanup_state SET last_started_at=clock_timestamp(),last_success_at=CASE WHEN p_success THEN clock_timestamp() ELSE last_success_at END,consecutive_failures=CASE WHEN p_success THEN 0 ELSE consecutive_failures+1 END,last_error=CASE WHEN p_success THEN NULL ELSE left(coalesce(p_error,'cleanup worker failed'),1000) END,updated_at=clock_timestamp() WHERE id=1;
  IF NOT p_success THEN
    IF NOT EXISTS(SELECT 1 FROM public.gamdir_voice_cleanup_alerts WHERE alert_type='cleaner_unhealthy' AND resolved_at IS NULL) THEN
      INSERT INTO public.gamdir_voice_cleanup_alerts(alert_type,detail) VALUES('cleaner_unhealthy',left(coalesce(p_error,'cleanup worker failed'),1000));
    END IF;
  ELSE UPDATE public.gamdir_voice_cleanup_alerts SET resolved_at=clock_timestamp() WHERE alert_type='cleaner_unhealthy' AND resolved_at IS NULL; END IF;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_record_worker_heartbeat(boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_record_worker_heartbeat(boolean,text) TO service_role;

CREATE OR REPLACE FUNCTION public.gamdir_voice_cleanup_status(p_admin_id uuid)
RETURNS TABLE(healthy boolean,last_success_at timestamptz,consecutive_failures integer,last_error text,open_alerts bigint,overdue_recordings bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.gamdir_profiles WHERE id=p_admin_id AND role='admin') THEN RAISE EXCEPTION 'admin_required' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT public.gamdir_voice_cleanup_healthy(),s.last_success_at,s.consecutive_failures,s.last_error,
    (SELECT count(*) FROM public.gamdir_voice_cleanup_alerts a WHERE a.resolved_at IS NULL),
    (SELECT count(*) FROM public.gamdir_voice_sessions v WHERE v.recording_path IS NOT NULL AND v.recording_deleted_at IS NULL AND v.recording_delete_after<=clock_timestamp())
  FROM public.gamdir_voice_cleanup_state s WHERE s.id=1;
END; $$;
REVOKE ALL ON FUNCTION public.gamdir_voice_cleanup_status(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamdir_voice_cleanup_status(uuid) TO service_role;

-- No pg_cron schedule is enabled by this migration. Configure the Edge Function
-- only after server-side credentials and endpoint secrets have been provisioned.
