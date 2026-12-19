-- =============================================================================
-- Migration: 0079_lock_annual_target_after_submit.sql
-- Project:   GOThriveCoaching
-- Purpose:   제출(submitted)·승인(approved)된 목실기는 월별 실적 화면의 "영역 저장"으로
--            세부 목표의 년 목표량(annual_target)을 바꿀 수 없게 한다. (코드 검토 07)
--
-- 배경:
--   기획안 화면에서 세부 목표를 고치면 버전 증가·승인 해제·스냅샷이 함께 처리된다.
--   그런데 월별 실적 저장(0064)은 annual_target을 바로 바꿔, 승인 상태·버전은 그대로인데
--   달성률의 분모만 바뀌었다.
--
-- 바뀌는 것(0064 대비):
--   5) 년 목표량 단계에서 실제로 값이 바뀌는 목표가 있으면 기획안 행을 잠그고(FOR SHARE)
--      version_type을 확인한다. submitted·approved이면 'MOKSILGI_ANNUAL_TARGET_LOCKED'로
--      거부하고 트랜잭션 전체(월별 기록 포함)를 되돌린다.
--      값이 같거나 비어 있으면(화면에서 읽기 전용으로 보낸 값 등) 그대로 통과한다.
--   draft·self_updated·review_requested 상태는 지금처럼 바꿀 수 있다.
--   승인 뒤 목표량을 바꾸려면 기획안 화면에서 고친다(버전 증가·승인 해제 흐름).
--
-- 잠금 순서: advisory 잠금 → (값이 바뀔 때만) 기획안 행 FOR SHARE.
--   코치 검토(0065)·제출(0071)은 기획안 행 FOR UPDATE만 쓰고 advisory 잠금·월별 기록을
--   건드리지 않으므로 교착이 생기지 않는다.
--
-- 그대로인 것: 나머지 저장·요약 계산, 표 구조·RLS, 실행 권한, SECURITY INVOKER.
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백: 0064 파일의 함수 정의를 다시 실행한다.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.save_my_moksilgi_monthly_area_records(
  p_plan_id uuid,
  p_area_id uuid,
  p_year integer,
  p_month integer,
  p_items jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_profile_id uuid;
  v_now timestamptz := now();
  v_item_count integer;
  v_matched_count integer;
  v_saved_count integer;
  v_annual_mismatch integer;
  v_annual_changes integer;
  v_plan_version_type text;
  v_spiritual numeric := 0;
  v_intellectual numeric := 0;
  v_physical numeric := 0;
  v_social numeric := 0;
  v_total numeric := 0;
  v_average numeric := 0;
BEGIN
  v_profile_id := public.current_profile_id();
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100
     OR p_month IS NULL OR p_month < 1 OR p_month > 12 THEN
    RAISE EXCEPTION 'MOKSILGI_INVALID_PERIOD' USING ERRCODE = '22023';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'MOKSILGI_EMPTY_ITEMS' USING ERRCODE = '22023';
  END IF;

  -- 1) 본인의 활성 기획안과 그 기획안의 영역인지 확인
  IF NOT EXISTS (
    SELECT 1
    FROM public.moksilgi_plans p
    JOIN public.moksilgi_goal_areas a
      ON a.plan_id = p.id
    WHERE p.id = p_plan_id
      AND p.profile_id = v_profile_id
      AND p.status = 'active'
      AND p.deleted_at IS NULL
      AND a.id = p_area_id
      AND a.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'MOKSILGI_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 2) 같은 기획안·연도·월 저장은 차례로 처리(요약을 서로 덮어쓰지 않도록)
  PERFORM pg_advisory_xact_lock(
    hashtextextended('moksilgi_monthly:' || p_plan_id::text || ':' || p_year || ':' || p_month, 0)
  );

  -- 3) 모든 세부 목표가 이 기획안·영역에 속하고, 중복·빈 id가 없는지 확인
  -- (임시 테이블 권한에 기대지 않도록 각 문장에서 p_items를 바로 읽는다)
  SELECT count(*) INTO v_item_count FROM jsonb_array_elements(p_items);

  SELECT count(DISTINCT d.id) INTO v_matched_count
  FROM jsonb_to_recordset(p_items) AS i(detail_goal_id uuid)
  JOIN public.moksilgi_detail_goals d
    ON d.id = i.detail_goal_id
  WHERE d.plan_id = p_plan_id
    AND d.area_id = p_area_id
    AND d.deleted_at IS NULL;

  IF v_matched_count <> v_item_count THEN
    RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_MISMATCH' USING ERRCODE = 'P0002';
  END IF;

  -- 4) 월별 기록 한 번에 저장(있으면 수정, 없으면 생성)
  INSERT INTO public.moksilgi_monthly_records (
    plan_id, area_id, detail_goal_id, profile_id, year, month,
    target_value, actual_value, achievement_rate,
    daily_checks_json, weekly_counts_json, comment,
    created_at, updated_at, deleted_at
  )
  SELECT
    p_plan_id, p_area_id, i.detail_goal_id, v_profile_id, p_year, p_month,
    i.target_value, i.actual_value, COALESCE(i.achievement_rate, 0),
    CASE WHEN jsonb_typeof(i.daily_checks_json) = 'object' THEN i.daily_checks_json ELSE '{}'::jsonb END,
    CASE WHEN jsonb_typeof(i.weekly_counts_json) = 'object' THEN i.weekly_counts_json ELSE '{}'::jsonb END,
    i.comment,
    v_now, v_now, NULL
  FROM jsonb_to_recordset(p_items) AS i(
    detail_goal_id uuid,
    target_value numeric,
    actual_value numeric,
    achievement_rate numeric,
    daily_checks_json jsonb,
    weekly_counts_json jsonb,
    comment text
  )
  ON CONFLICT (detail_goal_id, year, month) WHERE deleted_at IS NULL
  DO UPDATE SET
    target_value = EXCLUDED.target_value,
    actual_value = EXCLUDED.actual_value,
    achievement_rate = EXCLUDED.achievement_rate,
    -- 바꾼 날짜(daily_check_changes)가 있으면 최신 기록에 그 날짜만 덮어쓴다.
    -- jsonb || NULL 은 NULL이므로, 바꾼 날짜 값이 없으면 보낸 전체 값을 쓴다.
    daily_checks_json = COALESCE(
      public.moksilgi_monthly_records.daily_checks_json || (
        SELECT CASE WHEN jsonb_typeof(c.daily_check_changes) = 'object' THEN c.daily_check_changes END
        FROM jsonb_to_recordset(p_items) AS c(detail_goal_id uuid, daily_check_changes jsonb)
        WHERE c.detail_goal_id = EXCLUDED.detail_goal_id
        LIMIT 1
      ),
      EXCLUDED.daily_checks_json
    ),
    weekly_counts_json = EXCLUDED.weekly_counts_json,
    comment = EXCLUDED.comment,
    updated_at = EXCLUDED.updated_at
  WHERE public.moksilgi_monthly_records.profile_id = v_profile_id;

  GET DIAGNOSTICS v_saved_count = ROW_COUNT;
  IF v_saved_count <> v_item_count THEN
    RAISE EXCEPTION 'MOKSILGI_RECORD_SAVE_INCOMPLETE' USING ERRCODE = 'P0001';
  END IF;

  -- 4-1) 바꾼 날짜만 반영한 매일 체크 목표는 합친 체크로 실적·성취율 다시 계산
  --      (행은 위 저장으로 이미 이 트랜잭션이 잠그고 있다)
  UPDATE public.moksilgi_monthly_records r
  SET actual_value = (
        SELECT count(*)::numeric
        FROM jsonb_each(r.daily_checks_json) AS e
        WHERE e.value = 'true'::jsonb
      ),
      achievement_rate = CASE
        WHEN r.target_value IS NULL OR r.target_value <= 0 THEN 0
        ELSE GREATEST(0, (
          SELECT count(*)::numeric
          FROM jsonb_each(r.daily_checks_json) AS e
          WHERE e.value = 'true'::jsonb
        ) / r.target_value * 100)
      END
  FROM jsonb_to_recordset(p_items) AS c(detail_goal_id uuid, daily_check_changes jsonb)
  WHERE r.detail_goal_id = c.detail_goal_id
    AND jsonb_typeof(c.daily_check_changes) = 'object'
    AND r.plan_id = p_plan_id
    AND r.profile_id = v_profile_id
    AND r.year = p_year
    AND r.month = p_month
    AND r.deleted_at IS NULL;

  -- 5) 년 목표량: 값이 바뀐 목표만 수정하고 모두 반영됐는지 확인
  -- 5-0) 제출·승인된 기획안은 여기서 년 목표량을 바꿀 수 없다(기획안 화면에서 수정)
  SELECT count(*) INTO v_annual_changes
  FROM jsonb_to_recordset(p_items) AS i(detail_goal_id uuid, annual_target numeric)
  JOIN public.moksilgi_detail_goals d
    ON d.id = i.detail_goal_id
  WHERE d.plan_id = p_plan_id
    AND d.deleted_at IS NULL
    AND i.annual_target IS NOT NULL
    AND i.annual_target >= 0
    AND d.annual_target IS DISTINCT FROM i.annual_target;

  IF v_annual_changes > 0 THEN
    SELECT p.version_type::text
      INTO v_plan_version_type
    FROM public.moksilgi_plans p
    WHERE p.id = p_plan_id
      AND p.profile_id = v_profile_id
      AND p.deleted_at IS NULL
    FOR SHARE;

    IF v_plan_version_type IN ('submitted', 'approved') THEN
      RAISE EXCEPTION 'MOKSILGI_ANNUAL_TARGET_LOCKED' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.moksilgi_detail_goals d
  SET annual_target = i.annual_target,
      updated_at = v_now
  FROM jsonb_to_recordset(p_items) AS i(detail_goal_id uuid, annual_target numeric)
  WHERE d.id = i.detail_goal_id
    AND d.plan_id = p_plan_id
    AND d.deleted_at IS NULL
    AND i.annual_target IS NOT NULL
    AND i.annual_target >= 0
    AND d.annual_target IS DISTINCT FROM i.annual_target;

  SELECT count(*) INTO v_annual_mismatch
  FROM jsonb_to_recordset(p_items) AS i(detail_goal_id uuid, annual_target numeric)
  JOIN public.moksilgi_detail_goals d
    ON d.id = i.detail_goal_id
  WHERE i.annual_target IS NOT NULL
    AND i.annual_target >= 0
    AND d.annual_target IS DISTINCT FROM i.annual_target;

  IF v_annual_mismatch > 0 THEN
    RAISE EXCEPTION 'MOKSILGI_ANNUAL_TARGET_SAVE_INCOMPLETE' USING ERRCODE = 'P0001';
  END IF;

  -- 6) 월별 요약 한 번만 계산
  WITH visible_areas AS (
    SELECT a.id, a.area_key::text AS area_key
    FROM public.moksilgi_goal_areas a
    WHERE a.plan_id = p_plan_id
      AND a.deleted_at IS NULL
      AND a.area_key::text <> 'other'
  ),
  month_records AS (
    SELECT r.detail_goal_id, GREATEST(0, r.achievement_rate) AS rate
    FROM public.moksilgi_monthly_records r
    WHERE r.plan_id = p_plan_id
      AND r.profile_id = v_profile_id
      AND r.year = p_year
      AND r.month = p_month
      AND r.deleted_at IS NULL
  ),
  area_rates AS (
    SELECT
      va.area_key,
      count(d.id) AS detail_count,
      CASE
        WHEN count(d.id) = 0 THEN 0::numeric
        ELSE sum(COALESCE(mr.rate, 0)) / count(d.id)
      END AS rate
    FROM visible_areas va
    LEFT JOIN public.moksilgi_detail_goals d
      ON d.area_id = va.id
     AND d.plan_id = p_plan_id
     AND d.deleted_at IS NULL
    LEFT JOIN month_records mr
      ON mr.detail_goal_id = d.id
    GROUP BY va.id, va.area_key
  )
  SELECT
    COALESCE(max(rate) FILTER (WHERE area_key = 'spiritual'), 0),
    COALESCE(max(rate) FILTER (WHERE area_key = 'intellectual'), 0),
    COALESCE(max(rate) FILTER (WHERE area_key = 'physical'), 0),
    COALESCE(max(rate) FILTER (WHERE area_key = 'social'), 0),
    COALESCE(sum(rate), 0),
    COALESCE(avg(rate) FILTER (WHERE detail_count > 0), 0)
  INTO v_spiritual, v_intellectual, v_physical, v_social, v_total, v_average
  FROM area_rates;

  INSERT INTO public.moksilgi_monthly_summaries (
    plan_id, profile_id, year, month,
    spiritual_rate, intellectual_rate, physical_rate, social_rate, other_rate,
    total_rate, average_rate, created_at, updated_at, deleted_at
  )
  VALUES (
    p_plan_id, v_profile_id, p_year, p_month,
    v_spiritual, v_intellectual, v_physical, v_social, 0,
    v_total, v_average, v_now, v_now, NULL
  )
  ON CONFLICT (plan_id, year, month) WHERE deleted_at IS NULL
  DO UPDATE SET
    spiritual_rate = EXCLUDED.spiritual_rate,
    intellectual_rate = EXCLUDED.intellectual_rate,
    physical_rate = EXCLUDED.physical_rate,
    social_rate = EXCLUDED.social_rate,
    other_rate = EXCLUDED.other_rate,
    total_rate = EXCLUDED.total_rate,
    average_rate = EXCLUDED.average_rate,
    updated_at = EXCLUDED.updated_at
  WHERE public.moksilgi_monthly_summaries.profile_id = v_profile_id;

  GET DIAGNOSTICS v_saved_count = ROW_COUNT;
  IF v_saved_count <> 1 THEN
    RAISE EXCEPTION 'MOKSILGI_SUMMARY_SAVE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  RETURN v_item_count;
END;
$$;

REVOKE ALL ON FUNCTION public.save_my_moksilgi_monthly_area_records(uuid, uuid, integer, integer, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_my_moksilgi_monthly_area_records(uuid, uuid, integer, integer, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_my_moksilgi_monthly_area_records(uuid, uuid, integer, integer, jsonb) TO authenticated;

-- 적용 후 확인:
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'save_my_moksilgi_monthly_area_records';
--   (prosecdef = false 이어야 함: SECURITY INVOKER)
--   SELECT position('MOKSILGI_ANNUAL_TARGET_LOCKED' in prosrc) > 0
--   FROM pg_proc WHERE proname = 'save_my_moksilgi_monthly_area_records';
--   (true 이어야 함)
-- =============================================================================
