-- =============================================================================
-- Migration: 0083_admin_overview_metrics_function.sql
-- Project:   GOThriveCoaching
-- Purpose:   관리자 개요 '운영 지표'의 관계·제출 숫자 6개를 DB 안에서 한 번에 센다
--            (검토 03 2단계).
--
-- 배경:
--   - 앱이 범위 안 회원 id 전체를 1,000건씩 읽은 뒤, 그 id를 150개씩 나눠
--     진행 중 관계·주간 기록·일일 기록·월간 회고를 끝까지 내려받아 메모리에서 셌다.
--     회원이 늘수록 요청 수와 내려받는 행 수가 함께 늘었다.
--
-- 바뀌는 것:
--   get_admin_overview_metrics(p_scopes, p_week_start, p_week_end, p_year, p_month)
--   숫자 6개가 든 한 줄을 돌려준다.
--     active_relationships        진행 중(status='active')·삭제되지 않은 관계 수
--     active_coaches              그 관계의 서로 다른 코치 수
--     active_coachees             그 관계의 서로 다른 코칭 대상자 수
--     submitted_weekly            그 코칭 대상자 중 이번 주와 겹치는 주간 기록을 제출한 사람 수
--     submitted_daily             그 코칭 대상자 중 이번 주 코치 공유 일일 기록을 제출한 사람 수
--     submitted_monthly           그 코칭 대상자 중 이번 달 코치 공유 월간 회고를 제출한 사람 수
--   p_scopes가 NULL이면 전체(최고관리자·global): 코칭 대상자 프로필 조건 없이 모든 관계.
--   p_scopes가 있으면 삭제되지 않은 코칭 대상자 프로필의 소속 칸 하나가 범위와 같은 관계만.
--   범위 칸은 앱 admin-scope의 SCOPE_PROFILE_COLUMN과 같은 6개
--   (country·region·organization·church·group·cohort).
--   제출 판정은 앱과 같다: status='submitted' 이거나 submitted_at이 있으면 제출.
--   일일 기록·월간 회고는 shared_with_coach=true, visibility='coach'만.
--
-- 그대로인 것:
--   - 누가 어떤 범위를 보는지(권한 판정)는 앱이 정하고, 함수는 넘겨받은 범위로 세기만 한다.
--   - 표 구조·데이터·RLS 정책, 기존 함수, 주간 기록 저장 규칙
--
-- 실행 권한: service_role만 실행할 수 있다(anon·authenticated는 막음).
-- SECURITY INVOKER라 호출한 역할의 권한·RLS로 동작한다.
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백:
--   DROP FUNCTION IF EXISTS public.get_admin_overview_metrics(jsonb, date, date, integer, integer);
-- =============================================================================

-- p_scopes 예: [{"column":"church_id","id":"<uuid>"}]
-- 알 수 없는 칸·uuid 모양이 아닌 id 항목은 무시한다.
-- 배열이지만 쓸 수 있는 항목이 하나도 없으면 아무 관계도 맞지 않아 0을 돌려준다.
CREATE OR REPLACE FUNCTION public.get_admin_overview_metrics(
  p_scopes jsonb,
  p_week_start date,
  p_week_end date,
  p_year integer,
  p_month integer
)
RETURNS TABLE (
  active_relationships bigint,
  active_coaches bigint,
  active_coachees bigint,
  submitted_weekly bigint,
  submitted_daily bigint,
  submitted_monthly bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH scopes AS (
    SELECT DISTINCT s."column" AS scope_column, s.id::uuid AS scope_id
    FROM jsonb_to_recordset(
      CASE WHEN jsonb_typeof(p_scopes) = 'array' THEN p_scopes ELSE '[]'::jsonb END
    ) AS s("column" text, id text)
    WHERE s.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND s."column" IN (
        'country_id', 'region_id', 'organization_id',
        'church_id', 'group_id', 'cohort_id'
      )
  ),
  rel AS (
    SELECT r.coach_profile_id, r.coachee_profile_id
    FROM public.coaching_relationships r
    WHERE r.status::text = 'active'
      AND r.deleted_at IS NULL
      AND (
        p_scopes IS NULL
        OR EXISTS (
          SELECT 1
          FROM public.profiles p
          JOIN scopes s ON (
               (s.scope_column = 'country_id' AND p.country_id = s.scope_id)
            OR (s.scope_column = 'region_id' AND p.region_id = s.scope_id)
            OR (s.scope_column = 'organization_id' AND p.organization_id = s.scope_id)
            OR (s.scope_column = 'church_id' AND p.church_id = s.scope_id)
            OR (s.scope_column = 'group_id' AND p.group_id = s.scope_id)
            OR (s.scope_column = 'cohort_id' AND p.cohort_id = s.scope_id)
          )
          WHERE p.id = r.coachee_profile_id
            AND p.deleted_at IS NULL
        )
      )
  ),
  coachees AS (
    SELECT DISTINCT rel.coachee_profile_id AS profile_id FROM rel
  )
  SELECT
    (SELECT count(*) FROM rel),
    (SELECT count(DISTINCT rel.coach_profile_id) FROM rel),
    (SELECT count(*) FROM coachees),
    (
      SELECT count(*)
      FROM coachees c
      WHERE EXISTS (
        SELECT 1
        FROM public.weekly_logs w
        WHERE w.coachee_profile_id = c.profile_id
          AND w.week_start <= p_week_end
          AND w.week_end >= p_week_start
          AND w.deleted_at IS NULL
          AND (w.status::text = 'submitted' OR w.submitted_at IS NOT NULL)
      )
    ),
    (
      SELECT count(*)
      FROM coachees c
      WHERE EXISTS (
        SELECT 1
        FROM public.daily_records d
        WHERE d.profile_id = c.profile_id
          AND d.shared_with_coach = true
          AND d.visibility::text = 'coach'
          AND d.record_date >= p_week_start
          AND d.record_date <= p_week_end
          AND d.deleted_at IS NULL
          AND (d.status::text = 'submitted' OR d.submitted_at IS NOT NULL)
      )
    ),
    (
      SELECT count(*)
      FROM coachees c
      WHERE EXISTS (
        SELECT 1
        FROM public.monthly_reflections m
        WHERE m.profile_id = c.profile_id
          AND m.shared_with_coach = true
          AND m.visibility::text = 'coach'
          AND m.year = p_year
          AND m.month = p_month
          AND m.deleted_at IS NULL
          AND (m.status::text = 'submitted' OR m.submitted_at IS NOT NULL)
      )
    );
$$;

REVOKE ALL ON FUNCTION public.get_admin_overview_metrics(jsonb, date, date, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_admin_overview_metrics(jsonb, date, date, integer, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_overview_metrics(jsonb, date, date, integer, integer) TO service_role;

-- 적용 후 확인:
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'get_admin_overview_metrics';
-- =============================================================================
