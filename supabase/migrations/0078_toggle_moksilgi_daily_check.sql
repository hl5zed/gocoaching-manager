-- =============================================================================
-- Migration: 0078_toggle_moksilgi_daily_check.sql
-- Project:   GOThriveCoaching
-- Purpose:   홈 화면 "오늘 할 일" 체크 저장 전체를 한 트랜잭션으로 처리한다.
--
-- 배경:
--   홈 체크(toggleMyMoksilgiDailyCheck)는 날짜 체크·실적·성취율 저장과
--   월별 요약 재계산(0063 recalculate_my_moksilgi_monthly_summary)을 따로 요청했다.
--   요약 재계산이 실패하면 화면에는 저장 실패가 뜨지만 체크는 이미 DB에 남고,
--   월별 요약은 예전 숫자로 남았다.
--
-- 바뀌는 것:
--   toggle_my_moksilgi_daily_check(p_plan_id, p_detail_goal_id, p_year, p_month, p_day, p_checked)
--     1) 로그인한 본인(current_profile_id)의 활성 기획안인지 확인
--     2) 세부 목표가 그 기획안의 "매일 체크"(daily_check) 목표인지 확인
--     3) 0062·0063과 같은 잠금 키('moksilgi_monthly:<plan>:<year>:<month>')로 잠금
--     4) 이 달 기록을 행 잠금으로 읽고, 지정한 날짜 하나만 바꿔 저장
--        - 체크 값은 앱 readDailyChecks와 같이 1일~말일 모두 true/false로 정리한다
--        - 실적 = 체크된 날 수
--        - 목표량 = 저장된 이 달 목표량 → 세부 목표 월 목표량 → 그 달 일수 (0은 없는 값으로 봄)
--        - 성취율 = 실적 ÷ 목표량 × 100 (목표량 0 이하면 0, 음수는 0 — 앱 calculateAchievementRate와 같음)
--        - 기록이 없으면 새로 만든다(주간 횟수 {}, 코멘트 null — 예전 앱 동작과 같음)
--        - 코멘트·주간 횟수·다른 날짜 체크는 건드리지 않는다
--     5) 월별 요약은 0063 함수를 같은 트랜잭션 안에서 부른다
--        (같은 트랜잭션의 advisory 잠금은 다시 걸어도 막히지 않는다. 요약 계산 SQL을 복사하지 않는다)
--   중간에 하나라도 실패하면 체크·실적·요약 모두 저장되지 않는다.
--
-- 그대로인 것: 0062·0063·0064 함수, 요약 계산 기준, 표 구조·데이터·RLS
--   (SECURITY INVOKER라 기존 RLS 적용), 영역 저장 흐름.
--
-- 실행 권한: authenticated만(anon 막음). 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 배포 순서: 이 파일을 운영 DB에 먼저 적용하고 확인한 뒤 앱 코드를 배포한다.
--   (앱이 먼저 배포되면 함수가 없어 홈 체크가 실패한다)
--
-- 롤백:
--   앱 코드를 이전 커밋으로 되돌린 뒤
--   DROP FUNCTION IF EXISTS public.toggle_my_moksilgi_daily_check(uuid, uuid, integer, integer, integer, boolean);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.toggle_my_moksilgi_daily_check(
  p_plan_id uuid,
  p_detail_goal_id uuid,
  p_year integer,
  p_month integer,
  p_day integer,
  p_checked boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_profile_id uuid;
  v_now timestamptz := now();
  v_days_in_month integer;
  v_area_id uuid;
  v_monthly_target numeric;
  v_record_id uuid;
  v_record_target numeric;
  v_record_checks jsonb;
  v_checks jsonb;
  v_actual numeric;
  v_target numeric;
  v_rate numeric;
  v_saved_count integer;
BEGIN
  v_profile_id := public.current_profile_id();
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100
     OR p_month IS NULL OR p_month < 1 OR p_month > 12 THEN
    RAISE EXCEPTION 'MOKSILGI_INVALID_PERIOD' USING ERRCODE = '22023';
  END IF;

  v_days_in_month := EXTRACT(
    DAY FROM (make_date(p_year, p_month, 1) + interval '1 month' - interval '1 day')
  )::integer;

  IF p_day IS NULL OR p_day < 1 OR p_day > v_days_in_month OR p_checked IS NULL THEN
    RAISE EXCEPTION 'MOKSILGI_INVALID_DAY' USING ERRCODE = '22023';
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

  -- 2) 그 기획안의 매일 체크 목표인지 확인
  SELECT d.area_id, d.monthly_target
  INTO v_area_id, v_monthly_target
  FROM public.moksilgi_detail_goals d
  WHERE d.id = p_detail_goal_id
    AND d.plan_id = p_plan_id
    AND d.deleted_at IS NULL
    AND d.measurement_type::text = 'daily_check';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MOKSILGI_DETAIL_GOAL_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- 3) 영역 저장(0062·0064)·요약 재계산(0063)과 같은 잠금 키
  PERFORM pg_advisory_xact_lock(
    hashtextextended('moksilgi_monthly:' || p_plan_id::text || ':' || p_year || ':' || p_month, 0)
  );

  -- 4) 이 달 기록을 행 잠금으로 읽기
  SELECT r.id, r.target_value, r.daily_checks_json
  INTO v_record_id, v_record_target, v_record_checks
  FROM public.moksilgi_monthly_records r
  WHERE r.detail_goal_id = p_detail_goal_id
    AND r.profile_id = v_profile_id
    AND r.year = p_year
    AND r.month = p_month
    AND r.deleted_at IS NULL
  FOR UPDATE;

  -- 1일~말일을 true/false로 정리하고 지정한 날짜만 바꾼다(앱 readDailyChecks와 같은 기준)
  SELECT jsonb_object_agg(
           day_no::text,
           CASE
             WHEN day_no = p_day THEN p_checked
             ELSE COALESCE(
               CASE WHEN jsonb_typeof(v_record_checks) = 'object'
                    THEN v_record_checks -> day_no::text = 'true'::jsonb END,
               false
             )
           END
         )
  INTO v_checks
  FROM generate_series(1, v_days_in_month) AS day_no;

  SELECT count(*)::numeric INTO v_actual
  FROM jsonb_each(v_checks) AS e
  WHERE e.value = 'true'::jsonb;

  -- 저장된 이 달 목표량 → 세부 목표 월 목표량 → 그 달 일수 (앱의 || 처럼 0·null은 건너뜀)
  v_target := COALESCE(NULLIF(v_record_target, 0), NULLIF(v_monthly_target, 0), v_days_in_month);
  v_rate := CASE
    WHEN v_target IS NULL OR v_target <= 0 THEN 0
    ELSE GREATEST(0, v_actual / v_target * 100)
  END;

  IF v_record_id IS NOT NULL THEN
    UPDATE public.moksilgi_monthly_records
    SET daily_checks_json = v_checks,
        actual_value = v_actual,
        target_value = v_target,
        achievement_rate = v_rate,
        updated_at = v_now
    WHERE id = v_record_id
      AND profile_id = v_profile_id;
  ELSE
    -- 동시에 처음 만드는 경우도 위 advisory 잠금으로 차례 처리되므로 고유 인덱스 충돌이 나지 않는다.
    INSERT INTO public.moksilgi_monthly_records (
      plan_id, area_id, detail_goal_id, profile_id, year, month,
      target_value, actual_value, achievement_rate,
      daily_checks_json, weekly_counts_json, comment,
      created_at, updated_at, deleted_at
    )
    VALUES (
      p_plan_id, v_area_id, p_detail_goal_id, v_profile_id, p_year, p_month,
      v_target, v_actual, v_rate,
      v_checks, '{}'::jsonb, NULL,
      v_now, v_now, NULL
    );
  END IF;

  GET DIAGNOSTICS v_saved_count = ROW_COUNT;
  IF v_saved_count <> 1 THEN
    RAISE EXCEPTION 'MOKSILGI_RECORD_SAVE_FAILED' USING ERRCODE = 'P0001';
  END IF;

  -- 5) 월별 요약을 같은 트랜잭션에서 다시 계산(실패하면 위 저장도 함께 취소된다)
  PERFORM public.recalculate_my_moksilgi_monthly_summary(p_plan_id, p_year, p_month);
END;
$$;

COMMENT ON FUNCTION public.toggle_my_moksilgi_daily_check(uuid, uuid, integer, integer, integer, boolean) IS
  '홈 "오늘 할 일" 체크: 날짜 하나 체크·실적·성취율·월별 요약을 한 트랜잭션으로 저장한다. 본인 활성 기획안만. 0078.';

REVOKE ALL ON FUNCTION public.toggle_my_moksilgi_daily_check(uuid, uuid, integer, integer, integer, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.toggle_my_moksilgi_daily_check(uuid, uuid, integer, integer, integer, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.toggle_my_moksilgi_daily_check(uuid, uuid, integer, integer, integer, boolean) TO authenticated;

-- 적용 후 확인:
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'toggle_my_moksilgi_daily_check';
--   (1행, prosecdef = false 이어야 함: SECURITY INVOKER)
-- =============================================================================
