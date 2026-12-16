-- =============================================================================
-- Migration: 0066_mark_approved_moksilgi_version.sql
-- Project:   GOThriveCoaching
-- Purpose:   코치가 목실기를 승인하면 그 버전의 스냅샷(moksilgi_plan_versions)도
--            승인본(is_approved)으로 표시하고, 이미 승인된 기획안의 예전 데이터를 바로잡는다.
--
-- 배경:
--   "코치 승인본"은 moksilgi_plan_versions.is_approved = true 인 최신 스냅샷으로 표시된다
--   (getLastApprovedVersion, 목표 화면 "코치 승인 완료 vN", 목실기 버전 기록 색).
--   그런데 is_approved는 0041이 기존 기획안마다 만든 v1 스냅샷에만 true였고,
--   코치 승인(0065 save_coach_moksilgi_review 포함)은 스냅샷을 표시하지 않았다.
--   → 0041 이전 기획안: v22를 승인해도 "승인본 v1"로 보임
--   → 0041 이후 기획안: 승인본이 없어 "코치 승인 완료" 안내가 나오지 않음
--
-- 바뀌는 것:
--   1) save_coach_moksilgi_review 교체 (인자·반환 같음)
--      검토 상태가 확인 완료·승인이면 같은 트랜잭션 안에서
--        - 그 버전의 스냅샷이 있으면 is_approved·approved_at·approved_by 기록
--        - 없으면 0041과 같은 방식으로 현재 내용 스냅샷을 만들어 승인본으로 저장
--      검토 기록의 version_id는 이 스냅샷 id. 나머지 동작은 0065와 같다.
--   2) 예전 데이터 정리
--      지금 version_type = 'approved' 인 기획안은 현재 version_number가 승인된 버전이다
--      (승인은 버전 번호를 올리지 않고, 코치이 수정·제출은 상태를 바꾼다).
--      그 버전의 스냅샷이 아직 승인본이 아니면 기획안의 approved_at·approved_by_profile_id로 표시한다.
--      스냅샷이 없는 기획안은 만들지 않는다(다음 승인부터 함수가 처리).
--
-- 그대로인 것:
--   - 스냅샷의 version_type·snapshot_json(이미 있는 스냅샷 내용은 바꾸지 않음)
--   - 0041이 만든 v1 승인본, 보완 요청·검토 중일 때의 동작
--   - 표 구조·RLS 정책, 코치이 목실기 저장·제출 흐름, 화면 코드
--
-- 한계: 승인 뒤 이미 코치이가 다시 수정한 기획안은 예전에 승인된 버전 번호가 남아 있지 않아
--       과거 승인을 되살리지 않는다.
--
-- 실행 권한: 0065와 같이 service_role만 실행할 수 있다.
-- 다시 실행해도 안전하다(CREATE OR REPLACE, 정리는 아직 표시 안 된 행만).
--
-- 롤백: 0065 파일의 함수 정의를 다시 실행 (정리한 데이터는 되돌리지 않음)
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

  -- 6) 상태 결정 (앱의 예전 planVersionTypeFromReview와 같은 규칙)
  v_new_version_type := CASE
    WHEN p_review_status = 'changes_requested' THEN 'review_requested'
    WHEN p_review_status IN ('confirmed', 'approved') THEN 'approved'
    WHEN v_plan_version_type = 'approved' THEN 'approved'
    ELSE 'submitted'
  END;

  -- 7) 기획안 상태 변경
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

  -- 8) 승인(확인 완료·승인)이면 그 버전 스냅샷을 승인본으로 표시 (없으면 현재 내용으로 만듦)
  --    이미 승인된 기획안에 '검토 중' 메모만 남길 때는 스냅샷 승인 정보를 바꾸지 않는다.
  IF p_review_status IN ('confirmed', 'approved') THEN
    IF v_version_id IS NOT NULL THEN
      UPDATE public.moksilgi_plan_versions v
      SET is_approved = true,
          approved_at = v_now,
          approved_by = p_coach_profile_id
      WHERE v.id = v_version_id;

      GET DIAGNOSTICS v_updated = ROW_COUNT;
      IF v_updated <> 1 THEN
        RAISE EXCEPTION 'MOKSILGI_REVIEW_VERSION_MARK_FAILED' USING ERRCODE = 'P0001';
      END IF;
    ELSE
      INSERT INTO public.moksilgi_plan_versions AS v (
        plan_id,
        version_number,
        version_type,
        snapshot_json,
        change_reason,
        created_by,
        is_approved,
        approved_at,
        approved_by,
        created_at
      )
      SELECT
        p.id,
        p.version_number,
        'approved',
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
        '코치 승인 시 스냅샷 생성',
        p.profile_id,
        true,
        v_now,
        p_coach_profile_id,
        v_now
      FROM public.moksilgi_plans p
      WHERE p.id = p_plan_id
      -- 운영 DB에는 (plan_id, version_number) 고유 인덱스가 없어 ON CONFLICT를 쓰지 않는다.
      -- 기획안 행을 잠근 상태에서 위에서 없음을 확인했으므로 일반 INSERT로 충분하다.
      RETURNING v.id INTO v_version_id;

      IF v_version_id IS NULL THEN
        RAISE EXCEPTION 'MOKSILGI_REVIEW_VERSION_MARK_FAILED' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  -- 9) 피드백 저장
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

  review_id := v_review_id;
  version_id := v_version_id;
  plan_version_type := v_new_version_type;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.save_coach_moksilgi_review(uuid, uuid, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_coach_moksilgi_review(uuid, uuid, integer, text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_coach_moksilgi_review(uuid, uuid, integer, text, text) TO service_role;

-- 예전 데이터 정리: 지금 승인 상태인 기획안의 현재 버전 스냅샷을 승인본으로 표시
UPDATE public.moksilgi_plan_versions v
SET is_approved = true,
    approved_at = COALESCE(p.approved_at, p.updated_at),
    approved_by = p.approved_by_profile_id
FROM public.moksilgi_plans p
WHERE v.plan_id = p.id
  AND v.version_number = p.version_number
  AND p.version_type = 'approved'
  AND p.deleted_at IS NULL
  AND v.is_approved = false;

-- 적용 후 확인:
--   SELECT prosrc LIKE '%MOKSILGI_REVIEW_VERSION_MARK_FAILED%' FROM pg_proc
--   WHERE proname = 'save_coach_moksilgi_review';
-- =============================================================================
