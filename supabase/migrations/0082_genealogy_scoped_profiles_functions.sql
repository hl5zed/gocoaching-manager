-- =============================================================================
-- Migration: 0082_genealogy_scoped_profiles_functions.sql
-- Project:   GOThriveCoaching
-- Purpose:   코칭 계보 화면의 배정 후보와 관계 회원 프로필을 관리 범위 기준으로
--            DB 안에서 한 번에 고르는 읽기 전용 함수 두 개를 추가한다(검토 09 2단계).
--
-- 배경:
--   - 배정 후보: 앱이 범위와 관계없이 전체 후보 역할(user_roles)과 그 회원 프로필을
--     따로 읽은 뒤 메모리에서 범위로 걸렀다. 회원이 늘수록 읽는 양이 늘었다.
--   - 관계 회원: 관계(0061)를 읽은 뒤 관계에 나오는 회원 id로 프로필을 다시 읽었다.
--
-- 바뀌는 것:
--   1) get_genealogy_assign_candidates(p_scopes jsonb)
--      활성 후보 역할(coach·coach_maker·coachee)이 있는 활성 회원 프로필과
--      그 역할 목록(candidate_roles)을 돌려준다.
--      p_scopes가 NULL이면 전체(최고관리자·global), 아니면 회원 소속 칸이
--      범위와 같은 회원만(country·region·organization·church).
--      앱의 profileMatchesScope와 같은 기준이며, 다른 범위 종류는 회원과 맞지 않는다.
--   2) get_genealogy_relationship_profiles(p_scopes jsonb, p_status text)
--      p_status 관계에 나오는 코치·코치이 프로필(삭제되지 않은 회원, 모든 상태)과
--      활성 후보 역할 목록을 돌려준다.
--      p_scopes가 NULL이면 그 상태의 전체 관계, 아니면 0061
--      get_genealogy_scoped_relationships와 같은 관계 집합 기준.
--
-- 그대로인 것:
--   - 누가 어떤 범위를 볼 수 있는지(권한 판정)는 앱이 정하고,
--     함수는 넘겨받은 범위로 행을 고르기만 한다. 앱은 받은 뒤에도 기존 판정을 그대로 한다.
--   - 표 구조·데이터·RLS 정책, 0061 함수, 코칭 관계 배정·종료·코치 변경 흐름
--
-- 실행 권한: service_role만 실행할 수 있다(anon·authenticated는 막음).
-- SECURITY INVOKER라 호출한 역할의 권한·RLS로 동작한다.
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백:
--   DROP FUNCTION IF EXISTS public.get_genealogy_relationship_profiles(jsonb, text);
--   DROP FUNCTION IF EXISTS public.get_genealogy_assign_candidates(jsonb);
-- =============================================================================

-- p_scopes 예: [{"scope_type":"country","scope_id":"<uuid>"}]
-- 'global'·알 수 없는 범위·scope_id 없거나 uuid 모양이 아닌 항목은 무시한다.
CREATE OR REPLACE FUNCTION public.get_genealogy_assign_candidates(
  p_scopes jsonb
)
RETURNS TABLE (
  id uuid,
  email text,
  full_name text,
  display_name text,
  primary_role text,
  ministry_position text,
  status text,
  country_id uuid,
  region_id uuid,
  organization_id uuid,
  church_id uuid,
  group_id uuid,
  generation_number integer,
  candidate_roles text[]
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
    WHERE s.scope_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND s.scope_type IN ('country', 'region', 'organization', 'church')
  ),
  candidate_roles AS (
    SELECT ur.profile_id,
           array_agg(DISTINCT ur.role::text ORDER BY ur.role::text) AS roles
    FROM public.user_roles ur
    WHERE ur.role::text IN ('coach', 'coach_maker', 'coachee')
      AND ur.status::text = 'active'
      AND ur.is_active = true
      AND ur.deleted_at IS NULL
    GROUP BY ur.profile_id
  )
  SELECT
    p.id::uuid,
    p.email::text,
    p.full_name::text,
    p.display_name::text,
    p.primary_role::text,
    p.ministry_position::text,
    p.status::text,
    p.country_id::uuid,
    p.region_id::uuid,
    p.organization_id::uuid,
    p.church_id::uuid,
    p.group_id::uuid,
    p.generation_number::integer,
    cr.roles
  FROM public.profiles p
  JOIN candidate_roles cr ON cr.profile_id = p.id
  WHERE p.status::text = 'active'
    AND p.deleted_at IS NULL
    AND (
      p_scopes IS NULL
      OR EXISTS (
        SELECT 1 FROM scopes s
        WHERE (s.scope_type = 'country' AND p.country_id = s.scope_id)
           OR (s.scope_type = 'region' AND p.region_id = s.scope_id)
           OR (s.scope_type = 'organization' AND p.organization_id = s.scope_id)
           OR (s.scope_type = 'church' AND p.church_id = s.scope_id)
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.get_genealogy_relationship_profiles(
  p_scopes jsonb,
  p_status text
)
RETURNS TABLE (
  id uuid,
  email text,
  full_name text,
  display_name text,
  primary_role text,
  ministry_position text,
  status text,
  country_id uuid,
  region_id uuid,
  organization_id uuid,
  church_id uuid,
  group_id uuid,
  generation_number integer,
  candidate_roles text[]
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH rel AS (
    SELECT r.coach_profile_id, r.coachee_profile_id
    FROM public.coaching_relationships r
    WHERE p_scopes IS NULL
      AND r.status::text = p_status
      AND r.deleted_at IS NULL
    UNION ALL
    SELECT g.coach_profile_id, g.coachee_profile_id
    FROM public.get_genealogy_scoped_relationships(p_scopes, p_status) g
    WHERE p_scopes IS NOT NULL
  ),
  rel_profile_ids AS (
    SELECT coach_profile_id AS profile_id FROM rel
    UNION
    SELECT coachee_profile_id FROM rel
  ),
  candidate_roles AS (
    SELECT ur.profile_id,
           array_agg(DISTINCT ur.role::text ORDER BY ur.role::text) AS roles
    FROM public.user_roles ur
    JOIN rel_profile_ids ids ON ids.profile_id = ur.profile_id
    WHERE ur.role::text IN ('coach', 'coach_maker', 'coachee')
      AND ur.status::text = 'active'
      AND ur.is_active = true
      AND ur.deleted_at IS NULL
    GROUP BY ur.profile_id
  )
  SELECT
    p.id::uuid,
    p.email::text,
    p.full_name::text,
    p.display_name::text,
    p.primary_role::text,
    p.ministry_position::text,
    p.status::text,
    p.country_id::uuid,
    p.region_id::uuid,
    p.organization_id::uuid,
    p.church_id::uuid,
    p.group_id::uuid,
    p.generation_number::integer,
    COALESCE(cr.roles, ARRAY[]::text[])
  FROM public.profiles p
  JOIN rel_profile_ids ids ON ids.profile_id = p.id
  LEFT JOIN candidate_roles cr ON cr.profile_id = p.id
  WHERE p.deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.get_genealogy_assign_candidates(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_genealogy_assign_candidates(jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_genealogy_assign_candidates(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.get_genealogy_relationship_profiles(jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_genealogy_relationship_profiles(jsonb, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_genealogy_relationship_profiles(jsonb, text) TO service_role;

-- 적용 후 확인:
--   SELECT proname FROM pg_proc
--   WHERE proname IN ('get_genealogy_assign_candidates', 'get_genealogy_relationship_profiles');
-- =============================================================================
