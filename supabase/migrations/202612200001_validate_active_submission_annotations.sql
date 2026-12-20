-- Validate only the annotation array required by the task's configured work
-- surface. Existing revisions may contain stale annotations from an older tool
-- or task schema in hidden, inactive arrays; those must not block valid work on
-- the current configured surface.
CREATE OR REPLACE FUNCTION public.gamdir_validate_task_submission_quality()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_task public.gamdir_tasks%ROWTYPE;
  v_key text;
  v_active_keys text[];
  v_annotation jsonb;
  v_label text;
  v_required_tool text;
  v_count integer;
BEGIN
  IF NEW.status <> 'submitted' THEN RETURN NEW; END IF;
  SELECT * INTO v_task FROM public.gamdir_tasks WHERE id = NEW.task_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'P0002'; END IF;
  IF jsonb_typeof(v_task.label_set) IS DISTINCT FROM 'array' OR jsonb_array_length(v_task.label_set) = 0 THEN
    RAISE EXCEPTION 'task_label_set_required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(NEW.payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'submission_payload_invalid' USING ERRCODE = '22023';
  END IF;

  IF v_task.work_type = 'image' THEN
    v_required_tool := coalesce(v_task.annotation_tool, 'box');
    IF v_required_tool = 'polygon' THEN
      v_active_keys := ARRAY['polygons'];
      v_count := jsonb_array_length(coalesce(NEW.payload->'polygons', '[]'::jsonb));
    ELSIF v_required_tool = 'keypoint' THEN
      v_active_keys := ARRAY['keypoints'];
      v_count := jsonb_array_length(coalesce(NEW.payload->'keypoints', '[]'::jsonb));
    ELSIF v_required_tool = 'lidar' THEN
      v_active_keys := ARRAY['lidarBoxes'];
      v_count := jsonb_array_length(coalesce(NEW.payload->'lidarBoxes', '[]'::jsonb));
    ELSE
      v_active_keys := ARRAY['boxes'];
      v_count := jsonb_array_length(coalesce(NEW.payload->'boxes', '[]'::jsonb));
    END IF;
    IF v_count = 0 THEN RAISE EXCEPTION 'submission_tool_annotations_required' USING ERRCODE = '22023'; END IF;
  ELSIF v_task.work_type IN ('text', 'response') THEN
    v_active_keys := ARRAY['spans'];
    IF jsonb_array_length(coalesce(NEW.payload->'spans', '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'submission_spans_required' USING ERRCODE = '22023';
    END IF;
  ELSIF v_task.work_type IN ('audio', 'video') THEN
    v_active_keys := ARRAY['segments'];
    IF jsonb_array_length(coalesce(NEW.payload->'segments', '[]'::jsonb)) = 0 THEN
      RAISE EXCEPTION 'submission_segments_required' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_active_keys := ARRAY[]::text[];
  END IF;
  IF v_task.requires_upload AND jsonb_array_length(coalesce(NEW.evidence, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'submission_upload_required' USING ERRCODE = '22023';
  END IF;

  FOREACH v_key IN ARRAY v_active_keys LOOP
    IF NEW.payload ? v_key AND jsonb_typeof(NEW.payload->v_key) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'submission_annotations_invalid' USING ERRCODE = '22023';
    END IF;
    FOR v_annotation IN
      SELECT value FROM jsonb_array_elements(coalesce(NEW.payload->v_key, '[]'::jsonb)) AS entries(value)
    LOOP
      IF jsonb_typeof(v_annotation) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'submission_annotation_invalid' USING ERRCODE = '22023';
      END IF;
      v_label := nullif(trim(v_annotation->>'label'), '');
      IF v_label IS NULL OR NOT (v_task.label_set @> jsonb_build_array(v_label)) THEN
        RAISE EXCEPTION 'submission_label_not_configured' USING ERRCODE = '22023';
      END IF;
      IF v_key IN ('boxes', 'keypoints', 'lidarBoxes') AND (
        jsonb_typeof(v_annotation->'x') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'y') IS DISTINCT FROM 'number'
      ) THEN
        RAISE EXCEPTION 'submission_annotation_coordinates_invalid' USING ERRCODE = '22023';
      END IF;
      IF v_key IN ('boxes', 'keypoints') AND (
        (v_annotation->>'x')::numeric < 0 OR (v_annotation->>'y')::numeric < 0
      ) THEN
        RAISE EXCEPTION 'submission_annotation_coordinates_invalid' USING ERRCODE = '22023';
      END IF;
      IF v_key = 'boxes' AND (
        jsonb_typeof(v_annotation->'width') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'height') IS DISTINCT FROM 'number'
        OR (v_annotation->>'width')::numeric < 2 OR (v_annotation->>'height')::numeric < 2
      ) THEN
        RAISE EXCEPTION 'submission_box_size_invalid' USING ERRCODE = '22023';
      ELSIF v_key = 'lidarBoxes' AND (
        jsonb_typeof(v_annotation->'z') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'width') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'depth') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'height') IS DISTINCT FROM 'number'
        OR (v_annotation->>'width')::numeric <= 0 OR (v_annotation->>'depth')::numeric <= 0
        OR (v_annotation->>'height')::numeric <= 0
      ) THEN
        RAISE EXCEPTION 'submission_lidar_box_invalid' USING ERRCODE = '22023';
      ELSIF v_key = 'polygons' AND (
        jsonb_typeof(v_annotation->'points') IS DISTINCT FROM 'array'
        OR jsonb_array_length(coalesce(v_annotation->'points', '[]'::jsonb)) < 3
      ) THEN
        RAISE EXCEPTION 'submission_polygon_invalid' USING ERRCODE = '22023';
      ELSIF v_key = 'spans' AND (
        jsonb_typeof(v_annotation->'start') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'end') IS DISTINCT FROM 'number'
        OR (v_annotation->>'start')::numeric < 0
        OR (v_annotation->>'end')::numeric <= (v_annotation->>'start')::numeric
        OR nullif(trim(v_annotation->>'text'), '') IS NULL
      ) THEN
        RAISE EXCEPTION 'submission_span_invalid' USING ERRCODE = '22023';
      ELSIF v_key = 'segments' AND (
        jsonb_typeof(v_annotation->'start') IS DISTINCT FROM 'number'
        OR jsonb_typeof(v_annotation->'end') IS DISTINCT FROM 'number'
        OR (v_annotation->>'start')::numeric < 0
        OR (v_annotation->>'end')::numeric <= (v_annotation->>'start')::numeric
      ) THEN
        RAISE EXCEPTION 'submission_segment_invalid' USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.gamdir_validate_task_submission_quality() FROM PUBLIC, anon, authenticated;
