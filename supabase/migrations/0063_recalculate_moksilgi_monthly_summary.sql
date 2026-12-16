-- =============================================================================
-- Migration: 0063_recalculate_moksilgi_monthly_summary.sql
-- Project:   GOThriveCoaching
-- Purpose:   홈 화면 "오늘 할 일" 체크 저장 뒤의 월별 요약 재계산을
--            0062 영역 저장과 같은 잠금 안에서 하도록 DB 함수로 옮긴다.
--
-- 배경:
--   0062 영역 저장은 같은 기획안·연도·월 저장을 트랜잭션 잠금으로 차례 처리한다.
--   그런데 홈 체크 저장은 앱에서 월 기록을 읽어 요약을 계산하고 덮어써서
--   잠금을 쓰지 않았다. 영역 저장과 동시에 실행되면 먼저 읽은 기록으로 계산한
--   요약이 나중에 저장돼, 요약 숫자가 실제 기록과 어긋날 수 있었다.
--   (앱의 요청은 각각 별도 트랜잭션이라 앱 쪽에서는 잠금을 공유할 수 없다.)
--
-- 바뀌는 것:
--   recalculate_my_moksilgi_monthly_summary(p_plan_id, p_year, p_month)
--     1) 로그인한 본인(current_profile_id)의 활성 기획안인지 확인
--     2) 0062와 같은 잠금 키('moksilgi_monthly:<plan>:<year>:<month>')로 잠금
--     3) 잠금을 얻은 뒤 커밋된 이 달 기록으로 요약을 계산해 저장
--   잠금 뒤에 기록을 읽으므로, 영역 저장과 겹쳐도 마지막 요약은 항상 최신 기록 기준이다.
--
-- 요약 계산 기준: 0062의 6) 단계와 같다(같이 고칠 것).
--   숨긴 영역('other')·삭제된 영역·삭제된 세부 목표 제외, 영역 성취율 = 세부 목표 평균
--   (기록 없으면 0, 음수는 0), 세부 목표 없는 영역은 0이고 평균에서 빠짐,
--   total_rate = 영역 합, average_rate = 세부 목표 있는 영역 평균, other_rate = 0.
--
-- 그대로인 것:
--   - 홈 체크의 기록 저장(updated_at 비교 후 최대 3번 재시도), 계산식
--   - 0062 함수, 표 구조·데이터·RLS(SECURITY INVOKER라 기존 RLS 적용)
--
-- 실행 권한: authenticated만(anon 막음). 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백:
--   DROP FUNCTION IF EXISTS public.recalculate_my_moksilgi_monthly_summary(uuid, integer, integer);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.recalculate_my_moksilgi_monthly_summary(
  p_plan_id uuid,
  p_year integer,
  p_month integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_profile_id uuid;
  v_now timestamptz := now();
  v_saved_count integer;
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

  -- 1) 본인의 활성 기획안인지 확인
  IF NOT EXISTS (
    SELECT 1
    FROM public.moksilgi_plans p
    WHERE p.id = p_plan_id
      AND p.profile_id = v_profile_id
      AND p.status = 'active'
      AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'MOKSILGI_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 2) 0062 영역 저장과 같은 잠금 키
  PERFORM pg_advisory_xact_lock(
    hashtextextended('moksilgi_monthly:' || p_plan_id::text || ':' || p_year || ':' || p_month, 0)
  );

  -- 3) 잠금 뒤 커밋된 기록으로 요약 계산(0062의 6) 단계와 같은 기준)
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
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_my_moksilgi_monthly_summary(uuid, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.recalculate_my_moksilgi_monthly_summary(uuid, integer, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.recalculate_my_moksilgi_monthly_summary(uuid, integer, integer) TO authenticated;

-- 적용 후 확인:
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'recalculate_my_moksilgi_monthly_summary';
--   (prosecdef = false 이어야 함: SECURITY INVOKER)
-- =============================================================================
