-- =============================================================================
-- Migration: 0062_save_moksilgi_monthly_area_records.sql
-- Project:   GOThriveCoaching
-- Purpose:   목실기 월별 기록 화면의 "영역 저장"을 DB 함수 하나(한 트랜잭션)로 처리한다.
--
-- 배경:
--   영역 저장 버튼은 세부 목표마다 저장 함수를 따로 불러
--     로그인 확인 → 기획안·세부 목표·기존 기록 읽기 → 기록 저장 → 구조 읽기
--     → 년 목표량 수정 → 월 기록 전체 읽기 → 요약 확인·저장
--   을 목표 수만큼 반복했다(목표 10개면 DB 작업 약 100개).
--   중간에 실패하면 앞 목표만 저장된 채 "저장 실패"가 표시됐고,
--   년 목표량 수정 결과는 확인하지 않았으며, 월별 요약은 다른 저장과 겹치면 덮어쓸 수 있었다.
--
-- 바뀌는 것:
--   save_my_moksilgi_monthly_area_records(p_plan_id, p_area_id, p_year, p_month, p_items)
--   한 트랜잭션 안에서
--     1) 로그인한 본인(current_profile_id)의 활성 기획안·영역인지 확인
--     2) 같은 기획안·연도·월 저장을 차례로 처리(트랜잭션 잠금)
--     3) 모든 세부 목표가 그 기획안·영역에 속하는지 확인(중복·누락이면 실패)
--     4) 월별 기록을 한 번에 저장(있으면 수정, 없으면 생성)
--     5) 년 목표량은 값이 바뀐 목표만 수정하고 반영됐는지 확인
--     6) 월별 요약을 마지막에 한 번만 계산해 저장
--   하나라도 실패하면 전부 되돌린다.
--
-- 요약 계산 기준(앱의 기존 recalculateSummaryWithContext와 같음):
--   - 숨긴 영역(area_key = 'other')·삭제된 영역·삭제된 세부 목표 제외
--   - 영역 성취율 = 그 영역 세부 목표들의 이 달 성취율 평균(기록 없으면 0, 음수는 0)
--   - 세부 목표가 없는 영역은 0이고 평균 계산에서 빠짐
--   - total_rate = 영역 성취율 합, average_rate = 세부 목표가 있는 영역들의 평균
--   - other_rate = 0
--
-- 그대로인 것:
--   - 실적·성취율 계산(앱이 계산해 넘김), 매일 체크·주간 횟수 정리 규칙
--   - 표 구조·데이터·RLS 정책(SECURITY INVOKER라 기존 RLS가 그대로 적용됨)
--   - 홈 화면 오늘 할 일 체크 저장, 목표 하나 저장 함수
--
-- p_items 형식(배열):
--   [{ "detail_goal_id": uuid, "target_value": number|null, "actual_value": number|null,
--      "achievement_rate": number, "daily_checks_json": object, "weekly_counts_json": object,
--      "comment": text|null, "annual_target": number|null }]
--
-- 실행 권한: authenticated만(anon 막음). 본인 확인은 current_profile_id()로 한다.
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백:
--   DROP FUNCTION IF EXISTS public.save_my_moksilgi_monthly_area_records(uuid, uuid, integer, integer, jsonb);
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
    daily_checks_json = EXCLUDED.daily_checks_json,
    weekly_counts_json = EXCLUDED.weekly_counts_json,
    comment = EXCLUDED.comment,
    updated_at = EXCLUDED.updated_at
  WHERE public.moksilgi_monthly_records.profile_id = v_profile_id;

  GET DIAGNOSTICS v_saved_count = ROW_COUNT;
  IF v_saved_count <> v_item_count THEN
    RAISE EXCEPTION 'MOKSILGI_RECORD_SAVE_INCOMPLETE' USING ERRCODE = 'P0001';
  END IF;

  -- 5) 년 목표량: 값이 바뀐 목표만 수정하고 모두 반영됐는지 확인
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
-- =============================================================================
