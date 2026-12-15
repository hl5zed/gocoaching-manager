-- =============================================================================
-- Migration: 0060_coach_maker_scope_query_functions.sql
-- Project:   GOThriveCoaching
-- Purpose:   코치메이커 대시보드·목실기 진행현황이 담당 범위만 읽도록
--            범위 조회를 PostgreSQL 안에서 처리하는 읽기 전용 함수를 추가한다.
--
-- 배경:
--   앱은 범위 안 회원이 100명(코치 통계)·200명(진행현황)을 넘으면
--   사전 필터를 끄고 서비스 전체의 진행 중 코칭 관계, 전체 기획안 주인 목록을
--   읽은 뒤 서버 메모리에서 걸렀다. 그래서 국가 범위 코치메이커 한 명의 조회 비용이
--   전 세계 회원 수에 비례했다.
--
-- 바뀌는 것:
--   1) profiles 소속 칸 6개(국가·지역·기관·교회·그룹·기수) 인덱스
--      (삭제되지 않은 회원만 대상).
--   2) get_scoped_active_relationships(p_scopes jsonb)
--      넘겨받은 범위 목록에 맞는 진행 중 코칭 관계만 돌려준다.
--      맞는 조건(앱의 기존 판정과 같음):
--        - 관계 자체의 범위(scope_type, scope_id)가 같음
--        - 코치 또는 코치이의 소속 칸이 그 범위와 같음(삭제되지 않은 회원)
--        - 범위가 'coach'이면 그 코치의 관계
--   3) get_moksilgi_plan_owner_ids(p_profile_ids uuid[])
--      넘겨받은 회원 가운데 보관·삭제되지 않은 목실기 기획안이 있는 회원 id만 돌려준다.
--
-- 그대로인 것:
--   - 누가 어떤 범위를 볼 수 있는지(권한 판정)는 앱이 지금처럼 정하고,
--     함수는 넘겨받은 범위·회원으로 행을 고르기만 한다. 앱의 최종 판정 코드도 그대로.
--   - 표 구조·데이터·RLS 정책, 코칭 관계·목실기 저장 흐름
--
-- 실행 권한: service_role만 실행할 수 있다(anon·authenticated는 막음).
-- SECURITY INVOKER라 호출한 역할의 권한·RLS로 동작한다.
--
-- 다시 실행해도 안전하다(IF NOT EXISTS / CREATE OR REPLACE).
--
-- 롤백:
--   DROP FUNCTION IF EXISTS public.get_scoped_active_relationships(jsonb);
--   DROP FUNCTION IF EXISTS public.get_moksilgi_plan_owner_ids(uuid[]);
--   DROP INDEX IF EXISTS public.idx_profiles_live_country_id;
--   DROP INDEX IF EXISTS public.idx_profiles_live_region_id;
--   DROP INDEX IF EXISTS public.idx_profiles_live_organization_id;
--   DROP INDEX IF EXISTS public.idx_profiles_live_church_id;
--   DROP INDEX IF EXISTS public.idx_profiles_live_group_id;
--   DROP INDEX IF EXISTS public.idx_profiles_live_cohort_id;
-- =============================================================================

-- 1) 소속 칸 인덱스 ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_live_country_id
  ON public.profiles (country_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_live_region_id
  ON public.profiles (region_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_live_organization_id
  ON public.profiles (organization_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_live_church_id
  ON public.profiles (church_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_live_group_id
  ON public.profiles (group_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_live_cohort_id
  ON public.profiles (cohort_id) WHERE deleted_at IS NULL;

-- 2) 범위에 맞는 진행 중 코칭 관계 ------------------------------------------------
-- p_scopes 예: [{"scope_type":"country","scope_id":"<uuid>"}, {"scope_type":"coach","scope_id":"<uuid>"}]
-- 'global'·알 수 없는 범위·scope_id 없는 항목은 무시한다(전체 범위는 앱이 함수를 부르지 않는다).
CREATE OR REPLACE FUNCTION public.get_scoped_active_relationships(p_scopes jsonb)
RETURNS TABLE (
  id uuid,
  coach_profile_id uuid,
  coachee_profile_id uuid,
  relationship_type text,
  status text,
  scope_type text,
  scope_id uuid,
  started_at timestamptz,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH scopes AS (
    SELECT DISTINCT s.scope_type, s.scope_id::uuid AS scope_id
    FROM jsonb_to_recordset(
      CASE WHEN jsonb_typeof(p_scopes) = 'array' THEN p_scopes ELSE '[]'::jsonb END
    ) AS s(scope_type text, scope_id text)
    WHERE s.scope_id IS NOT NULL
      AND s.scope_type IN ('country', 'region', 'organization', 'church', 'group', 'cohort', 'coach')
  ),
  scoped_profiles AS (
    SELECT p.id FROM public.profiles p
      JOIN scopes s ON s.scope_type = 'country' AND p.country_id = s.scope_id
      WHERE p.deleted_at IS NULL
    UNION
    SELECT p.id FROM public.profiles p
      JOIN scopes s ON s.scope_type = 'region' AND p.region_id = s.scope_id
      WHERE p.deleted_at IS NULL
    UNION
    SELECT p.id FROM public.profiles p
      JOIN scopes s ON s.scope_type = 'organization' AND p.organization_id = s.scope_id
      WHERE p.deleted_at IS NULL
    UNION
    SELECT p.id FROM public.profiles p
      JOIN scopes s ON s.scope_type = 'church' AND p.church_id = s.scope_id
      WHERE p.deleted_at IS NULL
    UNION
    SELECT p.id FROM public.profiles p
      JOIN scopes s ON s.scope_type = 'group' AND p.group_id = s.scope_id
      WHERE p.deleted_at IS NULL
    UNION
    SELECT p.id FROM public.profiles p
      JOIN scopes s ON s.scope_type = 'cohort' AND p.cohort_id = s.scope_id
      WHERE p.deleted_at IS NULL
  ),
  matched_ids AS (
    -- 관계 자체의 범위가 같음
    SELECT r.id FROM public.coaching_relationships r
      JOIN scopes s ON s.scope_type <> 'coach'
        AND r.scope_type = s.scope_type AND r.scope_id = s.scope_id
    UNION
    -- 'coach' 범위: 그 코치의 관계
    SELECT r.id FROM public.coaching_relationships r
      JOIN scopes s ON s.scope_type = 'coach' AND r.coach_profile_id = s.scope_id
    UNION
    -- 코치 소속이 범위 안
    SELECT r.id FROM public.coaching_relationships r
      JOIN scoped_profiles sp ON r.coach_profile_id = sp.id
    UNION
    -- 코치이 소속이 범위 안
    SELECT r.id FROM public.coaching_relationships r
      JOIN scoped_profiles sp ON r.coachee_profile_id = sp.id
  )
  SELECT
    r.id,
    r.coach_profile_id,
    r.coachee_profile_id,
    r.relationship_type,
    r.status,
    r.scope_type,
    r.scope_id,
    r.started_at,
    r.created_at
  FROM public.coaching_relationships r
  JOIN matched_ids m ON m.id = r.id
  WHERE r.status = 'active'
    AND r.deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.get_scoped_active_relationships(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_scoped_active_relationships(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_scoped_active_relationships(jsonb) TO service_role;

-- 3) 기획안이 있는 회원만 남기기 ------------------------------------------------
-- 앱이 정한 "볼 수 있는 회원" 목록을 받아, 보관·삭제되지 않은 기획안이 있는 회원만 돌려준다.
-- 요청 본문(POST)으로 받으므로 목록이 길어도 주소 길이 제한에 걸리지 않는다.
CREATE OR REPLACE FUNCTION public.get_moksilgi_plan_owner_ids(p_profile_ids uuid[])
RETURNS TABLE (profile_id uuid)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT DISTINCT mp.profile_id
  FROM public.moksilgi_plans mp
  WHERE mp.profile_id = ANY (COALESCE(p_profile_ids, ARRAY[]::uuid[]))
    AND mp.deleted_at IS NULL
    AND mp.status <> 'archived';
$$;

REVOKE ALL ON FUNCTION public.get_moksilgi_plan_owner_ids(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_moksilgi_plan_owner_ids(uuid[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_moksilgi_plan_owner_ids(uuid[]) TO service_role;

-- 적용 후 확인:
--   SELECT proname FROM pg_proc
--   WHERE proname IN ('get_scoped_active_relationships', 'get_moksilgi_plan_owner_ids');
--   SELECT indexname FROM pg_indexes WHERE indexname LIKE 'idx_profiles_live_%';
-- =============================================================================
