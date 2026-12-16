-- =============================================================================
-- Migration: 0065_save_coach_moksilgi_review.sql
-- Project:   GOThriveCoaching
-- Purpose:   코치의 목실기 검토(피드백 저장 + 기획안 상태 변경)를 한 트랜잭션으로
--            처리하고, 코치가 화면을 연 시점의 버전만 승인되도록 고정한다.
--
-- 배경:
--   createCoachReview()는 moksilgi_plan_reviews INSERT와 moksilgi_plans UPDATE를
--   따로 실행했고, 기획안 UPDATE가 실패해도 성공을 돌려줬다.
--   → 코치에게는 "승인 완료"가 보이는데 기획안은 제출 상태로 남을 수 있었다.
--   또 검토 기록의 version_id는 항상 null이었고 버전 번호를 비교하지 않아,
--   코치가 화면을 보는 동안 코치이가 수정하면 코치가 보지 않은 내용이 승인됐다.
--
-- 바뀌는 것:
--   save_coach_moksilgi_review(
--     p_plan_id, p_coach_profile_id, p_expected_version_number,
--     p_review_status, p_feedback_content)
--   한 트랜잭션 안에서:
--     1) 기획안 행을 잠금(FOR UPDATE) — 코치이의 동시 수정은 이 처리가 끝날 때까지 대기
--     2) 활성·삭제 안 됨 확인
--     3) 코치 프로필(삭제·익명화 안 됨)과 진행 중 코칭 관계 확인
--     4) 기획안 version_number가 p_expected_version_number와 같은지 확인
--        (다르면 MOKSILGI_REVIEW_VERSION_CHANGED)
--     5) 그 버전의 스냅샷(moksilgi_plan_versions) id를 version_id로 기록(없으면 null)
--     6) 피드백 저장 + 기획안 version_type·승인 정보 변경
--        (상태 결정 규칙은 앱의 기존 planVersionTypeFromReview와 같음)
--   하나라도 실패하면 전체가 되돌려진다.
--
-- 그대로인 것:
--   - 검토 상태 → 기획안 상태 규칙, version_number(코치 검토는 올리지 않음)
--   - moksilgi_plan_versions.is_approved (지금처럼 건드리지 않음)
--   - 표 구조·데이터·RLS 정책, 코치이 목실기 저장·제출 흐름
--
-- 실행 권한: service_role만 실행할 수 있다(anon·authenticated는 막음).
-- 코치 프로필 id는 서버가 로그인 세션으로 확인해 넘긴다.
-- SECURITY INVOKER라 호출한 역할의 권한으로 동작한다.
--
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백:
--   DROP FUNCTION IF EXISTS public.save_coach_moksilgi_review(uuid, uuid, integer, text, text);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.save_coach_moksilgi_review(
  p_plan_id uuid,
  p_coach_profile_id uuid,
  p_expected_version_number integer,
  p_review_status text,
  p_feedback_content text
)
RETURNS TABLE (
  review_id uuid,
  version_id uuid,
  plan_version_type text
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_plan_profile_id uuid;
  v_plan_version_number integer;
  v_plan_version_type text;
  v_new_version_type text;
  v_version_id uuid;
  v_review_id uuid;
  v_now timestamptz := now();
  v_feedback text := NULLIF(btrim(COALESCE(p_feedback_content, '')), '');
  v_updated integer;
BEGIN
  IF p_plan_id IS NULL OR p_coach_profile_id IS NULL OR p_expected_version_number IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_REVIEW_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  IF p_review_status IS NULL
     OR p_review_status NOT IN ('reviewing', 'changes_requested', 'confirmed', 'approved') THEN
    RAISE EXCEPTION 'MOKSILGI_REVIEW_INVALID_STATUS' USING ERRCODE = '22023';
  END IF;

  -- 1) 기획안 잠금 + 2) 활성·삭제 안 됨 확인
  SELECT p.profile_id, p.version_number, p.version_type
    INTO v_plan_profile_id, v_plan_version_number, v_plan_version_type
  FROM public.moksilgi_plans p
  WHERE p.id = p_plan_id
    AND p.status = 'active'
    AND p.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOKSILGI_REVIEW_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 3) 코치 프로필 + 진행 중 코칭 관계 확인
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles pr
    WHERE pr.id = p_coach_profile_id
      AND pr.deleted_at IS NULL
      AND pr.status::text <> 'anonymized'
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.coaching_relationships cr
    WHERE cr.coach_profile_id = p_coach_profile_id
      AND cr.coachee_profile_id = v_plan_profile_id
      AND cr.status::text = 'active'
      AND cr.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'MOKSILGI_REVIEW_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  -- 4) 코치가 본 버전인지 확인
  IF v_plan_version_number IS DISTINCT FROM p_expected_version_number THEN
    RAISE EXCEPTION 'MOKSILGI_REVIEW_VERSION_CHANGED' USING ERRCODE = 'P0001';
  END IF;

  -- 5) 그 버전의 스냅샷 id (없을 수 있음)
  SELECT v.id
    INTO v_version_id
  FROM public.moksilgi_plan_versions v
  WHERE v.plan_id = p_plan_id
    AND v.version_number = v_plan_version_number
  LIMIT 1;

  -- 6) 상태 결정 (앱의 planVersionTypeFromReview와 같은 규칙)
  v_new_version_type := CASE
    WHEN p_review_status = 'changes_requested' THEN 'review_requested'
    WHEN p_review_status IN ('confirmed', 'approved') THEN 'approved'
    WHEN v_plan_version_type = 'approved' THEN 'approved'
    ELSE 'submitted'
  END;

  INSERT INTO public.moksilgi_plan_reviews (
    plan_id,
    version_id,
    coach_profile_id,
    review_status,
    feedback_content,
    created_at,
    updated_at
  )
  VALUES (
    p_plan_id,
    v_version_id,
    p_coach_profile_id,
    p_review_status,
    v_feedback,
    v_now,
    v_now
  )
  RETURNING id INTO v_review_id;

  IF v_new_version_type = 'approved' THEN
    UPDATE public.moksilgi_plans p
    SET version_type = v_new_version_type,
        updated_at = v_now,
        approved_at = v_now,
        approved_by_profile_id = p_coach_profile_id
    WHERE p.id = p_plan_id
      AND p.version_number = p_expected_version_number
      AND p.deleted_at IS NULL;
  ELSE
    UPDATE public.moksilgi_plans p
    SET version_type = v_new_version_type,
        updated_at = v_now
    WHERE p.id = p_plan_id
      AND p.version_number = p_expected_version_number
      AND p.deleted_at IS NULL;
  END IF;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'MOKSILGI_REVIEW_PLAN_UPDATE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  review_id := v_review_id;
  version_id := v_version_id;
  plan_version_type := v_new_version_type;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.save_coach_moksilgi_review(uuid, uuid, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_coach_moksilgi_review(uuid, uuid, integer, text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_coach_moksilgi_review(uuid, uuid, integer, text, text) TO service_role;

-- 적용 후 확인:
--   SELECT proname FROM pg_proc WHERE proname = 'save_coach_moksilgi_review';
-- =============================================================================
