-- =============================================================================
-- Migration: 0061_genealogy_scoped_relationships_function.sql
-- Project:   GOThriveCoaching
-- Purpose:   코칭 계보 화면이 범위 관리자의 코칭 관계를 DB 안에서 한 번에 고르도록
--            읽기 전용 함수를 추가한다.
--
-- 배경:
--   계보 화면은 범위 관리자(국가·지역·기관·교회 등)일 때
--     ① 관계 자체의 범위가 같은 관계,
--     ② 범위 안 회원 id 전체,
--     ③ 그 회원들이 코치·코치이인 관계(회원 150명씩 나눠 조회)
--   를 따로 읽어 앱에서 합쳤다. 회원 수가 많을수록 요청 수가 늘었다.
--
-- 바뀌는 것:
--   get_genealogy_scoped_relationships(p_scopes jsonb, p_status text)
--   넘겨받은 범위 목록과 상태에 맞는 코칭 관계만 돌려준다.
--   맞는 조건(앱의 기존 계보 조회와 같음):
--     - 관계 자체의 범위(scope_type, scope_id)가 같음
--       (country·region·organization·church·group·cohort·coach 모두 이 조건만 사용)
--     - 코치 또는 코치이의 소속 칸이 범위와 같음
--       (country·region·organization·church만, 삭제되지 않은 회원만)
--     - 관계 상태가 p_status이고 삭제되지 않음
--   0060의 get_scoped_active_relationships와는 범위 기준이 다르다
--   (0060은 group·cohort 소속과 'coach' 범위의 코치 관계까지 포함, 진행 중만).
--
-- 그대로인 것:
--   - 누가 어떤 범위를 볼 수 있는지(권한 판정)는 앱이 정하고,
--     함수는 넘겨받은 범위로 행을 고르기만 한다.
--   - 최고관리자·global 범위는 앱이 함수를 부르지 않고 지금처럼 전체를 읽는다.
--   - 표 구조·데이터·RLS 정책, 코칭 관계 배정·종료 흐름
--
-- 실행 권한: service_role만 실행할 수 있다(anon·authenticated는 막음).
-- SECURITY INVOKER라 호출한 역할의 권한·RLS로 동작한다.
-- 소속 칸 인덱스는 0060의 idx_profiles_live_* 를 그대로 쓴다.
--
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백:
--   DROP FUNCTION IF EXISTS public.get_genealogy_scoped_relationships(jsonb, text);
-- =============================================================================

-- p_scopes 예: [{"scope_type":"country","scope_id":"<uuid>"}, {"scope_type":"group","scope_id":"<uuid>"}]
-- 'global'·알 수 없는 범위·scope_id 없거나 uuid 모양이 아닌 항목은 무시한다.
CREATE OR REPLACE FUNCTION public.get_genealogy_scoped_relationships(
  p_scopes jsonb,
  p_status text
)
RETURNS TABLE (
  id uuid,
  coach_profile_id uuid,
  coachee_profile_id uuid,
  status text,
  scope_type text,
  scope_id uuid,
  created_at timestamptz,
  updated_at timestamptz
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
  ),
  matched_ids AS (
    -- 관계 자체의 범위가 같음
    SELECT r.id FROM public.coaching_relationships r
      JOIN scopes s ON r.scope_type::text = s.scope_type AND r.scope_id = s.scope_id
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
    r.status::text,
    r.scope_type::text,
    r.scope_id,
    r.created_at,
    r.updated_at
  FROM public.coaching_relationships r
  JOIN matched_ids m ON m.id = r.id
  WHERE r.status::text = p_status
    AND r.deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.get_genealogy_scoped_relationships(jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_genealogy_scoped_relationships(jsonb, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_genealogy_scoped_relationships(jsonb, text) TO service_role;

-- 적용 후 확인:
--   SELECT proname FROM pg_proc WHERE proname = 'get_genealogy_scoped_relationships';
-- =============================================================================
