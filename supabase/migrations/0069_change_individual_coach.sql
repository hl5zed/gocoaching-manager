-- =============================================================================
-- Migration: 0069_change_individual_coach.sql
-- Project:   GOThriveCoaching
-- Purpose:   개인 코칭 담당 코치 변경(기존 관계 종료 + 새 관계 생성 + 세대 변경)을
--            한 트랜잭션으로 처리한다.
--
-- 배경:
--   담당 코치를 바꾸려면 코칭 계보 화면에서 "관계 종료" → 새 배정 → 세대 변경을
--   각각 따로 요청해야 했다. 중간 단계가 실패하면 담당 코치가 없는 상태로 남거나,
--   그 사이 다른 관리자가 다른 코치를 배정할 수 있었다.
--
-- 바뀌는 것:
--   change_individual_coach(
--     p_relationship_id, p_expected_coach_profile_id, p_new_coach_profile_id,
--     p_generation_number DEFAULT NULL)
--   한 트랜잭션 안에서:
--     1) 기존 관계 행을 잠금(FOR UPDATE)
--     2) 지우지 않은 진행 중(active) 개인 코칭인지 확인
--        (아니면 COACH_CHANGE_RELATIONSHIP_NOT_ACTIVE, 없으면 COACH_CHANGE_RELATIONSHIP_NOT_FOUND)
--     3) 담당 코치가 화면을 연 시점과 같은지 확인(다르면 COACH_CHANGE_RELATIONSHIP_CHANGED)
--     4) 새 코치가 지금 코치·코치이 본인이 아니고, 활성 프로필에 활성 coach·coach_maker
--        역할이 있는지 확인(아니면 COACH_CHANGE_INVALID_COACH)
--     5) 기존 관계를 ended로 바꾸고 ended_at 기록
--     6) 같은 relationship_type·scope_type·scope_id로 새 active 관계 생성
--        (0068 고유 인덱스로 코치이당 담당 코치 한 명 유지)
--     7) p_generation_number가 있으면 코치이 세대 변경
--        (변경 기록은 0032 트리거가 profile_generation_history에 남김)
--   하나라도 실패하면 전체가 되돌려진다.
--
-- 그대로인 것:
--   - 기존 배정(assignCoachingGenealogy)·관계 종료(endCoachingRelationship) 동작
--   - 표 구조·RLS 정책·0018·0068 인덱스, 관계 상태·유형 값
--
-- 실행 권한: service_role만 실행할 수 있다(anon·authenticated는 막음).
-- 관리 범위 확인은 서버(앱)가 로그인 세션으로 한 뒤 호출한다.
-- SECURITY INVOKER라 호출한 역할의 권한으로 동작한다.
--
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백:
--   DROP FUNCTION IF EXISTS public.change_individual_coach(uuid, uuid, uuid, integer);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.change_individual_coach(
  p_relationship_id uuid,
  p_expected_coach_profile_id uuid,
  p_new_coach_profile_id uuid,
  p_generation_number integer DEFAULT NULL
)
RETURNS TABLE (
  ended_relationship_id uuid,
  new_relationship_id uuid,
  changed_at timestamptz
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_relationship public.coaching_relationships%ROWTYPE;
  v_now timestamptz := now();
  v_new_id uuid;
  v_updated integer;
BEGIN
  IF p_relationship_id IS NULL
     OR p_expected_coach_profile_id IS NULL
     OR p_new_coach_profile_id IS NULL THEN
    RAISE EXCEPTION 'COACH_CHANGE_INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;

  IF p_generation_number IS NOT NULL AND p_generation_number < 1 THEN
    RAISE EXCEPTION 'COACH_CHANGE_INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;

  SELECT cr.*
    INTO v_relationship
  FROM public.coaching_relationships cr
  WHERE cr.id = p_relationship_id
    AND cr.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'COACH_CHANGE_RELATIONSHIP_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF v_relationship.status <> 'active'
     OR v_relationship.relationship_type <> 'individual_coaching' THEN
    RAISE EXCEPTION 'COACH_CHANGE_RELATIONSHIP_NOT_ACTIVE' USING ERRCODE = 'P0001';
  END IF;

  IF v_relationship.coach_profile_id <> p_expected_coach_profile_id THEN
    RAISE EXCEPTION 'COACH_CHANGE_RELATIONSHIP_CHANGED' USING ERRCODE = 'P0001';
  END IF;

  IF p_new_coach_profile_id = v_relationship.coach_profile_id
     OR p_new_coach_profile_id = v_relationship.coachee_profile_id THEN
    RAISE EXCEPTION 'COACH_CHANGE_INVALID_COACH' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur
      ON ur.profile_id = p.id
    WHERE p.id = p_new_coach_profile_id
      AND p.status = 'active'
      AND p.deleted_at IS NULL
      AND ur.role IN ('coach', 'coach_maker')
      AND ur.status = 'active'
      AND ur.is_active = true
      AND ur.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'COACH_CHANGE_INVALID_COACH' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.coaching_relationships cr
     SET status = 'ended',
         ended_at = v_now,
         updated_at = v_now
   WHERE cr.id = v_relationship.id
     AND cr.status = 'active'
     AND cr.deleted_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'COACH_CHANGE_END_FAILED' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.coaching_relationships (
    coach_profile_id,
    coachee_profile_id,
    relationship_type,
    status,
    scope_type,
    scope_id,
    started_at,
    created_at,
    updated_at
  )
  VALUES (
    p_new_coach_profile_id,
    v_relationship.coachee_profile_id,
    v_relationship.relationship_type,
    'active',
    v_relationship.scope_type,
    v_relationship.scope_id,
    v_now,
    v_now,
    v_now
  )
  RETURNING id INTO v_new_id;

  IF p_generation_number IS NOT NULL THEN
    UPDATE public.profiles p
       SET generation_number = p_generation_number,
           updated_at = v_now
     WHERE p.id = v_relationship.coachee_profile_id
       AND p.deleted_at IS NULL;

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 1 THEN
      RAISE EXCEPTION 'COACH_CHANGE_GENERATION_FAILED' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  ended_relationship_id := v_relationship.id;
  new_relationship_id := v_new_id;
  changed_at := v_now;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.change_individual_coach(uuid, uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.change_individual_coach(uuid, uuid, uuid, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_individual_coach(uuid, uuid, uuid, integer) TO service_role;

-- 적용 후 확인:
--   SELECT proname FROM pg_proc WHERE proname = 'change_individual_coach';
-- =============================================================================
