-- =============================================================================
-- Migration: 0071_submit_my_moksilgi.sql
-- Project:   GOThriveCoaching
-- Purpose:   코치이가 목실기를 코치에게 제출할 때 기획안 상태 변경과 제출 버전 스냅샷 저장을
--            DB 함수 한 트랜잭션으로 처리한다.
--
-- 배경:
--   submitMoksilgiToCoach는 기획안을 submitted로 바꾼 뒤 스냅샷(moksilgi_plan_versions)을
--   별도 요청으로 INSERT했고, 스냅샷 저장 결과를 확인하지 않았다.
--   스냅샷 저장이 실패해도 제출은 성공으로 보여, 코치가 본 제출 내용(그 버전)을 복원할 수 없었다.
--
-- 바뀌는 것:
--   submit_my_moksilgi(p_plan_id, p_profile_id) 추가
--     1) 기획안 행 잠금, 본인 소유·active·삭제 안 됨 확인
--     2) 이미 제출(submitted)·승인(approved) 상태면 거부
--     3) version_number + 1, version_type = submitted, change_reason(첫 제출/보완 후 재제출),
--        submitted_at, 승인 정보 비움
--     4) 같은 트랜잭션에서 새 버전 번호로 현재 내용 스냅샷 INSERT
--        (plan 전체·숨기지 않은 영역·세부 목표, 0066과 같은 형태)
--     하나라도 실패하면 전체를 되돌린다.
--
-- 그대로인 것: 상태 값, 표 구조, RLS, 회원 수정 저장·코치 검토(0065·0066) 흐름.
-- 운영 DB moksilgi_plan_versions에는 (plan_id, version_number) 고유 인덱스가 없어 ON CONFLICT를 쓰지 않는다.
-- 실행 권한: service_role만.
-- 롤백: DROP FUNCTION public.submit_my_moksilgi(uuid, uuid); (앱을 이전 커밋으로 되돌린 뒤)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.submit_my_moksilgi(
  p_plan_id uuid,
  p_profile_id uuid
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
  v_version_number integer;
  v_version_type text;
  v_next_version integer;
  v_change_reason text;
  v_version_id uuid;
  v_now timestamptz := now();
  v_updated integer;
BEGIN
  IF p_plan_id IS NULL OR p_profile_id IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_SUBMIT_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  -- 1) 기획안 잠금 + 소유·활성 확인
  SELECT p.version_number, p.version_type
    INTO v_version_number, v_version_type
  FROM public.moksilgi_plans p
  WHERE p.id = p_plan_id
    AND p.profile_id = p_profile_id
    AND p.status = 'active'
    AND p.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOKSILGI_SUBMIT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 2) 이미 제출·승인 상태면 거부
  IF v_version_type = 'submitted' THEN
    RAISE EXCEPTION 'MOKSILGI_SUBMIT_ALREADY_SUBMITTED' USING ERRCODE = 'P0001';
  END IF;

  IF v_version_type = 'approved' THEN
    RAISE EXCEPTION 'MOKSILGI_SUBMIT_ALREADY_APPROVED' USING ERRCODE = 'P0001';
  END IF;

  v_next_version := COALESCE(v_version_number, 1) + 1;
  v_change_reason := CASE
    WHEN v_version_type = 'review_requested' THEN '보완 후 재제출'
    ELSE '코치에게 제출'
  END;

  -- 3) 기획안 상태 변경
  UPDATE public.moksilgi_plans p
  SET version_number = v_next_version,
      version_type = 'submitted',
      change_reason = v_change_reason,
      submitted_at = v_now,
      approved_at = NULL,
      approved_by_profile_id = NULL,
      updated_at = v_now
  WHERE p.id = p_plan_id
    AND p.profile_id = p_profile_id
    AND p.deleted_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'MOKSILGI_SUBMIT_PLAN_UPDATE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  -- 4) 제출 버전 스냅샷 저장 (바뀐 기획안 행 기준)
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
    'submitted',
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
    v_change_reason,
    p_profile_id,
    v_now
  FROM public.moksilgi_plans p
  WHERE p.id = p_plan_id
  RETURNING v.id INTO v_version_id;

  IF v_version_id IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_SUBMIT_VERSION_CREATE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  version_id := v_version_id;
  version_number := v_next_version;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_my_moksilgi(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_my_moksilgi(uuid, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_my_moksilgi(uuid, uuid) TO service_role;

-- 적용 후 확인:
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'submit_my_moksilgi';
-- =============================================================================
