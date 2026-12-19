-- =============================================================================
-- Migration: 0080_save_my_moksilgi_detail_goal.sql
-- Project:   GOThriveCoaching
-- Purpose:   코치이가 세부 목표를 추가·수정·삭제할 때 내용 변경, 버전 번호 올리기,
--            버전 스냅샷 저장을 DB 함수 한 트랜잭션으로 처리한다. (코드 검토 08, 1단계)
--
-- 배경:
--   saveMyMoksilgiDetailGoal·deleteMyMoksilgiDetailGoal은 세부 목표를 먼저 저장한 뒤
--   버전 올리기와 스냅샷 저장을 별도 요청으로 보냈고, 실패해도 로그만 남기고 성공으로 안내했다.
--   그래서 내용은 바뀌었는데 버전 번호·스냅샷(moksilgi_plan_versions)이 빠질 수 있었다.
--   0072는 이미 빠진 기록을 채운 일회성 작업이다.
--
-- 바뀌는 것:
--   1) record_my_moksilgi_self_update(p_plan_id, p_profile_id, p_change_reason)
--        호출한 쪽이 기획안 행을 잠근 상태에서 버전 +1, self_updated 표시,
--        제출·승인 정보 비우기, 새 버전 스냅샷 INSERT를 한다.
--        (2단계에서 기본 정보·영역 수정도 이 함수를 다시 쓴다)
--   2) save_my_moksilgi_detail_goal(p_plan_id, p_profile_id, p_area_id,
--                                   p_detail_goal_id, p_action, p_values)
--        a) 기획안 행 잠금(FOR UPDATE), 본인 소유·active·삭제 안 됨 확인
--        b) p_action = 'upsert'
--             영역이 이 기획안의 것이고 숨기지 않았으며 'other'가 아닌지 확인
--             p_detail_goal_id가 있으면 수정, 없으면 영역 안 마지막 순서로 추가
--           p_action = 'delete'
--             이 기획안·영역의 세부 목표를 소프트 삭제(deleted_at)
--        c) 1)을 불러 버전 이력 저장
--     하나라도 실패하면 전체를 되돌린다.
--
-- 스냅샷 형태: 0071과 같다(plan 전체·숨기지 않은 영역·세부 목표).
-- 잠금 순서: 기획안 행 → 세부 목표. 월별 기록 저장(0079)도 기획안 행(FOR SHARE) 다음에
--   세부 목표를 고치므로 교착이 생기지 않는다.
-- (plan_id, version_number) 고유 인덱스(0072)가 있어 같은 번호가 두 번 저장되면 오류로 되돌린다.
--
-- 그대로인 것: 상태 값, 표 구조, RLS, 제출(0071)·코치 검토(0065·0066)·월별 기록 저장(0079).
--   입력 길이·숫자 검사는 지금처럼 앱에서 한다. measurement_type은 표의 CHECK 제약이 막는다.
-- 실행 권한: service_role만. SECURITY INVOKER.
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
-- 롤백(앱을 이전 커밋으로 되돌린 뒤):
--   DROP FUNCTION public.save_my_moksilgi_detail_goal(uuid, uuid, uuid, uuid, text, jsonb);
--   DROP FUNCTION public.record_my_moksilgi_self_update(uuid, uuid, text);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.record_my_moksilgi_self_update(
  p_plan_id uuid,
  p_profile_id uuid,
  p_change_reason text
)
RETURNS TABLE (
  version_id uuid,
  version_number integer
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_next_version integer;
  v_version_id uuid;
  v_now timestamptz := now();
BEGIN
  IF p_plan_id IS NULL OR p_profile_id IS NULL OR p_change_reason IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_SELF_UPDATE_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  -- 호출한 함수가 이미 잠갔어도 같은 트랜잭션이라 다시 잠가도 막히지 않는다.
  UPDATE public.moksilgi_plans p
  SET version_number = COALESCE(p.version_number, 1) + 1,
      version_type = 'self_updated',
      change_reason = p_change_reason,
      submitted_at = NULL,
      approved_at = NULL,
      approved_by_profile_id = NULL,
      updated_at = v_now
  WHERE p.id = p_plan_id
    AND p.profile_id = p_profile_id
    AND p.status = 'active'
    AND p.deleted_at IS NULL
  RETURNING p.version_number INTO v_next_version;

  IF v_next_version IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_SELF_UPDATE_PLAN_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.moksilgi_plan_versions AS v (
    plan_id,
    version_number,
    version_type,
    snapshot_json,
    change_reason,
    created_by,
    created_at
  )
  SELECT
    p.id,
    v_next_version,
    'self_updated',
    jsonb_build_object(
      'plan',
      to_jsonb(p),
      'goal_areas',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(a) ORDER BY a.sort_order)
        FROM public.moksilgi_goal_areas a
        WHERE a.plan_id = p.id
          AND a.deleted_at IS NULL
      ), '[]'::jsonb),
      'detail_goals',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(g) ORDER BY g.sort_order)
        FROM public.moksilgi_detail_goals g
        WHERE g.plan_id = p.id
          AND g.deleted_at IS NULL
      ), '[]'::jsonb)
    ),
    p_change_reason,
    p_profile_id,
    v_now
  FROM public.moksilgi_plans p
  WHERE p.id = p_plan_id
  RETURNING v.id INTO v_version_id;

  IF v_version_id IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_SELF_UPDATE_VERSION_CREATE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  version_id := v_version_id;
  version_number := v_next_version;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.record_my_moksilgi_self_update(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_my_moksilgi_self_update(uuid, uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_my_moksilgi_self_update(uuid, uuid, text) TO service_role;


CREATE OR REPLACE FUNCTION public.save_my_moksilgi_detail_goal(
  p_plan_id uuid,
  p_profile_id uuid,
  p_area_id uuid,
  p_detail_goal_id uuid,
  p_action text,
  p_values jsonb
)
RETURNS TABLE (
  detail_goal_id uuid,
  version_number integer
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_goal_id uuid;
  v_change_reason text;
  v_sort_order integer;
  v_version_number integer;
  v_now timestamptz := now();
  v_updated integer;
BEGIN
  IF p_plan_id IS NULL OR p_profile_id IS NULL OR p_area_id IS NULL
     OR p_action IS NULL OR p_action NOT IN ('upsert', 'delete') THEN
    RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  -- a) 기획안 행 잠금 + 소유·활성 확인
  PERFORM 1
  FROM public.moksilgi_plans p
  WHERE p.id = p_plan_id
    AND p.profile_id = p_profile_id
    AND p.status = 'active'
    AND p.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_PLAN_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF p_action = 'delete' THEN
    IF p_detail_goal_id IS NULL THEN
      RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_INVALID_INPUT' USING ERRCODE = '22023';
    END IF;

    UPDATE public.moksilgi_detail_goals d
    SET deleted_at = v_now,
        updated_at = v_now
    WHERE d.id = p_detail_goal_id
      AND d.plan_id = p_plan_id
      AND d.area_id = p_area_id
      AND d.deleted_at IS NULL
    RETURNING d.id INTO v_goal_id;

    IF v_goal_id IS NULL THEN
      RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    v_change_reason := '세부 목표 삭제';
  ELSE
    IF p_values IS NULL OR jsonb_typeof(p_values) <> 'object'
       OR NULLIF(btrim(COALESCE(p_values->>'title', '')), '') IS NULL THEN
      RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_INVALID_INPUT' USING ERRCODE = '22023';
    END IF;

    -- 영역이 이 기획안의 것이고 숨기지 않았으며 '기타'가 아닌지 확인
    PERFORM 1
    FROM public.moksilgi_goal_areas a
    WHERE a.id = p_area_id
      AND a.plan_id = p_plan_id
      AND a.deleted_at IS NULL
      AND a.area_key <> 'other';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_AREA_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    IF p_detail_goal_id IS NOT NULL THEN
      UPDATE public.moksilgi_detail_goals d
      SET title = p_values->>'title',
          description = p_values->>'description',
          annual_target = (p_values->>'annual_target')::numeric,
          monthly_target = (p_values->>'monthly_target')::numeric,
          unit = p_values->>'unit',
          measurement_type = COALESCE(p_values->>'measurement_type', 'monthly_number'),
          strategies_json = COALESCE(p_values->'strategies_json', '[]'::jsonb),
          updated_at = v_now
      WHERE d.id = p_detail_goal_id
        AND d.plan_id = p_plan_id
        AND d.area_id = p_area_id
        AND d.deleted_at IS NULL
      RETURNING d.id INTO v_goal_id;

      IF v_goal_id IS NULL THEN
        RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
      END IF;

      v_change_reason := '세부 목표 수정';
    ELSE
      -- 기획안 행을 잠근 상태라 같은 영역에 동시에 추가해도 순서 번호가 겹치지 않는다.
      SELECT count(*) + 1
        INTO v_sort_order
      FROM public.moksilgi_detail_goals d
      WHERE d.plan_id = p_plan_id
        AND d.area_id = p_area_id
        AND d.deleted_at IS NULL;

      INSERT INTO public.moksilgi_detail_goals AS d (
        plan_id,
        area_id,
        title,
        description,
        annual_target,
        monthly_target,
        unit,
        measurement_type,
        strategies_json,
        sort_order,
        created_at,
        updated_at,
        deleted_at
      )
      VALUES (
        p_plan_id,
        p_area_id,
        p_values->>'title',
        p_values->>'description',
        (p_values->>'annual_target')::numeric,
        (p_values->>'monthly_target')::numeric,
        p_values->>'unit',
        COALESCE(p_values->>'measurement_type', 'monthly_number'),
        COALESCE(p_values->'strategies_json', '[]'::jsonb),
        v_sort_order,
        v_now,
        v_now,
        NULL
      )
      RETURNING d.id INTO v_goal_id;

      v_change_reason := '세부 목표 추가';
    END IF;
  END IF;

  -- c) 같은 트랜잭션에서 버전 올리기 + 스냅샷 저장
  SELECT r.version_number
    INTO v_version_number
  FROM public.record_my_moksilgi_self_update(p_plan_id, p_profile_id, v_change_reason) r;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 OR v_version_number IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_SELF_UPDATE_VERSION_CREATE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  detail_goal_id := v_goal_id;
  version_number := v_version_number;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.save_my_moksilgi_detail_goal(uuid, uuid, uuid, uuid, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_my_moksilgi_detail_goal(uuid, uuid, uuid, uuid, text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_my_moksilgi_detail_goal(uuid, uuid, uuid, uuid, text, jsonb) TO service_role;

-- 적용 후 확인:
--   SELECT proname, prosecdef FROM pg_proc
--   WHERE proname IN ('record_my_moksilgi_self_update', 'save_my_moksilgi_detail_goal');
-- =============================================================================
