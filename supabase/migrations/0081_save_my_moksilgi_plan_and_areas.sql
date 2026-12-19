-- =============================================================================
-- Migration: 0081_save_my_moksilgi_plan_and_areas.sql
-- Project:   GOThriveCoaching
-- Purpose:   코치이가 목실기 기본 정보·목표 영역(이름·숨기기·양식 적용)을 고칠 때
--            내용 변경과 버전 이력(버전 +1·스냅샷)을 한 트랜잭션으로 처리한다.
--            (코드 검토 08, 2단계 — 1단계 0080은 세부 목표)
--
-- 배경:
--   saveMyMoksilgiPlan(기존 기획안 수정)은 내용·버전을 고친 뒤 스냅샷을 따로 저장했고,
--   saveMyMoksilgiAreaLabel·setMyMoksilgiAreaVisibility·applyMyMoksilgiAreaTemplate은
--   영역을 고친 뒤 버전 올리기·스냅샷을 따로 했다. 실패해도 로그만 남기고 성공으로 안내했다.
--
-- 바뀌는 것:
--   1) save_my_moksilgi_plan_info(p_plan_id, p_profile_id, p_values)
--        기획안 행 잠금(FOR UPDATE)·본인 소유·active 확인 → 기본 정보 칸 갱신
--        → record_my_moksilgi_self_update(0080)로 버전 +1·스냅샷.
--        상태(status)·소유자·생성/삭제 시각은 바꾸지 않는다(화면도 지금 값을 그대로 보낸다).
--   2) save_my_moksilgi_areas(p_plan_id, p_profile_id, p_changes, p_change_reason)
--        p_changes: [{ "id", "area_title", "area_subtitle", "hidden" }, ...]
--        기획안 행 잠금·확인 → 이 기획안의 영역 행만 갱신(숨긴 행 포함)
--        → 저장 직전 확인:
--             이번에 숨긴 영역에 세부 목표가 남아 있으면 거부
--             보이는 기본 영역이 하나도 없으면 거부
--        → record_my_moksilgi_self_update로 버전 +1·스냅샷.
--     하나라도 실패하면 전체를 되돌린다.
--
-- 잠금 순서: 기획안 행 → 영역·세부 목표 (0080·0079와 같음).
-- 그대로인 것: 상태 값, 표 구조, RLS, 최초 기획안 생성, 제출(0071)·코치 검토(0065·0066)·
--   월별 기록 저장(0079)·세부 목표 저장(0080). 입력 길이 검사는 지금처럼 앱에서 한다.
-- 실행 권한: service_role만. SECURITY INVOKER.
-- 다시 실행해도 안전하다(CREATE OR REPLACE). 0080이 먼저 적용되어 있어야 한다.
-- 롤백(앱을 이전 커밋으로 되돌린 뒤):
--   DROP FUNCTION public.save_my_moksilgi_plan_info(uuid, uuid, jsonb);
--   DROP FUNCTION public.save_my_moksilgi_areas(uuid, uuid, jsonb, text);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.save_my_moksilgi_plan_info(
  p_plan_id uuid,
  p_profile_id uuid,
  p_values jsonb
)
RETURNS TABLE (
  plan_id uuid,
  version_number integer
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_values public.moksilgi_plans;
  v_version_number integer;
  v_updated integer;
BEGIN
  IF p_plan_id IS NULL OR p_profile_id IS NULL
     OR p_values IS NULL OR jsonb_typeof(p_values) <> 'object'
     OR NULLIF(btrim(COALESCE(p_values->>'title', '')), '') IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_PLAN_INFO_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  -- 기획안 행 잠금 + 소유·활성 확인
  PERFORM 1
  FROM public.moksilgi_plans p
  WHERE p.id = p_plan_id
    AND p.profile_id = p_profile_id
    AND p.status = 'active'
    AND p.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOKSILGI_PLAN_INFO_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 표의 칸 형식(date·integer·jsonb)에 맞춰 값을 읽는다.
  v_values := jsonb_populate_record(NULL::public.moksilgi_plans, p_values);

  UPDATE public.moksilgi_plans p
  SET title = v_values.title,
      subtitle = COALESCE(v_values.subtitle, '목실기와 체크리스트'),
      period_start = v_values.period_start,
      period_end = v_values.period_end,
      written_at = v_values.written_at,
      author_name = v_values.author_name,
      region_name = v_values.region_name,
      team_name = v_values.team_name,
      regional_leader_name = v_values.regional_leader_name,
      coach_name = v_values.coach_name,
      role_label = v_values.role_label,
      generation_label = v_values.generation_label,
      mission_statement = v_values.mission_statement,
      mission_bible_verse = v_values.mission_bible_verse,
      mission_description = v_values.mission_description,
      vision_year = v_values.vision_year,
      vision_statement = v_values.vision_statement,
      vision_metrics = v_values.vision_metrics,
      vision_target = v_values.vision_target,
      vision_description = v_values.vision_description,
      core_values_json = COALESCE(v_values.core_values_json, '[]'::jsonb),
      main_goal = v_values.main_goal,
      main_goal_description = v_values.main_goal_description
  WHERE p.id = p_plan_id
    AND p.profile_id = p_profile_id
    AND p.deleted_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'MOKSILGI_PLAN_INFO_UPDATE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  -- 같은 트랜잭션에서 버전 올리기 + 스냅샷 저장(updated_at도 여기서 바뀐다)
  SELECT r.version_number
    INTO v_version_number
  FROM public.record_my_moksilgi_self_update(p_plan_id, p_profile_id, '목실기 기본 정보 수정') r;

  IF v_version_number IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_SELF_UPDATE_VERSION_CREATE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  plan_id := p_plan_id;
  version_number := v_version_number;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.save_my_moksilgi_plan_info(uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_my_moksilgi_plan_info(uuid, uuid, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_my_moksilgi_plan_info(uuid, uuid, jsonb) TO service_role;


CREATE OR REPLACE FUNCTION public.save_my_moksilgi_areas(
  p_plan_id uuid,
  p_profile_id uuid,
  p_changes jsonb,
  p_change_reason text
)
RETURNS TABLE (
  changed_count integer,
  version_number integer
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_expected integer;
  v_updated integer;
  v_blocked integer;
  v_visible integer;
  v_version_number integer;
  v_now timestamptz := now();
BEGIN
  IF p_plan_id IS NULL OR p_profile_id IS NULL
     OR p_changes IS NULL OR jsonb_typeof(p_changes) <> 'array'
     OR jsonb_array_length(p_changes) = 0
     OR NULLIF(btrim(COALESCE(p_change_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_AREAS_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  -- 기획안 행 잠금 + 소유·활성 확인
  PERFORM 1
  FROM public.moksilgi_plans p
  WHERE p.id = p_plan_id
    AND p.profile_id = p_profile_id
    AND p.status = 'active'
    AND p.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOKSILGI_AREAS_PLAN_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT count(DISTINCT c.id)
    INTO v_expected
  FROM jsonb_to_recordset(p_changes)
    AS c(id uuid, area_title text, area_subtitle text, hidden boolean);

  IF v_expected <> jsonb_array_length(p_changes) OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_changes)
      AS c(id uuid, area_title text, area_subtitle text, hidden boolean)
    WHERE c.id IS NULL
       OR c.hidden IS NULL
       OR NULLIF(btrim(COALESCE(c.area_title, '')), '') IS NULL
  ) THEN
    RAISE EXCEPTION 'MOKSILGI_AREAS_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  -- 이 기획안의 영역 행만 갱신한다(숨긴 행을 다시 보이게 하는 경우 포함).
  UPDATE public.moksilgi_goal_areas a
  SET area_title = c.area_title,
      area_subtitle = c.area_subtitle,
      deleted_at = CASE
        WHEN c.hidden THEN COALESCE(a.deleted_at, v_now)
        ELSE NULL
      END,
      updated_at = v_now
  FROM jsonb_to_recordset(p_changes)
    AS c(id uuid, area_title text, area_subtitle text, hidden boolean)
  WHERE a.id = c.id
    AND a.plan_id = p_plan_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> v_expected THEN
    RAISE EXCEPTION 'MOKSILGI_AREAS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 이번에 숨긴 영역에 세부 목표가 남아 있으면 거부
  SELECT count(*)
    INTO v_blocked
  FROM jsonb_to_recordset(p_changes)
    AS c(id uuid, area_title text, area_subtitle text, hidden boolean)
  JOIN public.moksilgi_detail_goals g
    ON g.area_id = c.id
   AND g.plan_id = p_plan_id
   AND g.deleted_at IS NULL
  WHERE c.hidden;

  IF v_blocked > 0 THEN
    RAISE EXCEPTION 'MOKSILGI_AREAS_HIDDEN_AREA_HAS_GOALS' USING ERRCODE = 'P0001';
  END IF;

  -- 보이는 기본 영역이 하나 이상 남아야 한다
  SELECT count(*)
    INTO v_visible
  FROM public.moksilgi_goal_areas a
  WHERE a.plan_id = p_plan_id
    AND a.deleted_at IS NULL
    AND a.area_key <> 'other';

  IF v_visible = 0 THEN
    RAISE EXCEPTION 'MOKSILGI_AREAS_NO_VISIBLE_AREA' USING ERRCODE = 'P0001';
  END IF;

  -- 같은 트랜잭션에서 버전 올리기 + 스냅샷 저장
  SELECT r.version_number
    INTO v_version_number
  FROM public.record_my_moksilgi_self_update(p_plan_id, p_profile_id, p_change_reason) r;

  IF v_version_number IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_SELF_UPDATE_VERSION_CREATE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  changed_count := v_updated;
  version_number := v_version_number;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.save_my_moksilgi_areas(uuid, uuid, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_my_moksilgi_areas(uuid, uuid, jsonb, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_my_moksilgi_areas(uuid, uuid, jsonb, text) TO service_role;

-- 적용 후 확인:
--   SELECT proname, prosecdef FROM pg_proc
--   WHERE proname IN ('save_my_moksilgi_plan_info', 'save_my_moksilgi_areas');
-- =============================================================================
