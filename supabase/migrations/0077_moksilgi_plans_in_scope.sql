-- =============================================================================
-- Migration: 0077_moksilgi_plans_in_scope.sql
-- Project:   GOThriveCoaching
-- Purpose:   목실기 기획안 조회의 권한 범위와 검색 조건을 DB 함수 하나로 옮긴다.
--
-- 배경:
--   진행 현황과 대시보드 요약은 기획안을 .in("profile_id", [...])로 조회했다.
--   이 목록은 요청 주소에 그대로 들어가 범위 인원이 1,000명이면 주소가 약 39,000자가 됐다.
--   검색·지역·세대 조건도 먼저 회원 ID를 최대 200개씩 찾아 .or(profile_id.in.(...))로
--   주소에 붙였고, 200명이 넘으면 그 조건을 DB에서 빼고 메모리에서만 걸러
--   페이지 건수가 실제와 달라질 수 있었다.
--   대시보드 대체 조회는 200명이 넘으면 서비스 전체 기획안을 읽은 뒤 메모리에서 걸렀다.
--
-- 바뀌는 것:
--   get_moksilgi_plans_in_scope(...) 함수를 추가한다. 앱은 supabase.rpc(...)로 부르며
--   (POST 본문으로 회원 목록·검색어 전달) 정렬·페이지·건수만 결과에 붙인다.
--   - 권한 범위: p_all_profiles = true(전체 권한)이거나 profile_id가 p_profile_ids 안.
--     둘 다 아니면 0행(p_profile_ids가 NULL이어도 0행).
--   - 검색 조건은 화면에 보이는 값과 같은 기준으로 거른다(대소문자 무시, 부분 일치).
--       검색어: 작성자 이름, 회원 표시 이름·이름·이메일
--       지역:   회원에 지역이 있으면 그 지역 이름(없으면 기획안 지역 이름), 아니면 기획안 지역 이름
--       세대:   회원 세대 번호가 있으면 "N세대", 아니면 기획안 세대 표기
--       팀·역할: 기획안 값
--   - SECURITY INVOKER, service_role만 실행 가능(앱 서버 전용). anon·authenticated는 실행 불가.
--   - LANGUAGE sql 한 문장 + SET 절 없음 → 함수가 바깥 쿼리에 합쳐져(inline)
--     정렬·페이지 조건과 함께 인덱스(idx_moksilgi_plans_profile_id 등)를 쓴다.
--     그래서 이름을 모두 public.으로 적는다.
--   - 같은 PR의 앞선 초안 함수 get_moksilgi_plans_for_profiles(uuid[])가 있으면 지운다.
--
-- 그대로인 것: moksilgi_plans·profiles·regions 표, RLS, 기존 인덱스, 0060의 함수들.
--
-- 배포 순서: 이 마이그레이션을 운영 DB에 먼저 적용한 뒤 앱 코드를 배포한다.
--   (코드가 먼저 나가면 목실기 진행 현황과 대시보드 요약이 "함수 없음" 오류로 실패한다.)
--
-- 다시 실행해도 안전하다(DROP IF EXISTS / CREATE OR REPLACE).
--
-- 적용 후 확인:
--   SELECT proname FROM pg_proc WHERE proname = 'get_moksilgi_plans_in_scope';   -- 1행
--   SELECT count(*) FROM public.get_moksilgi_plans_in_scope(NULL, true);          -- 전체 기획안 수
--   (PostgREST가 새 함수를 바로 못 찾으면: NOTIFY pgrst, 'reload schema';)
--
-- 되돌리기:
--   DROP FUNCTION IF EXISTS public.get_moksilgi_plans_in_scope(uuid[], boolean, text, text, text, text, text);
--   (앱 코드도 함께 이전 버전으로 되돌려야 한다.)
-- =============================================================================

DROP FUNCTION IF EXISTS public.get_moksilgi_plans_for_profiles(uuid[]);

CREATE OR REPLACE FUNCTION public.get_moksilgi_plans_in_scope(
  p_profile_ids      uuid[]  DEFAULT NULL,
  p_all_profiles     boolean DEFAULT false,
  p_search           text    DEFAULT NULL,
  p_region_name      text    DEFAULT NULL,
  p_generation_label text    DEFAULT NULL,
  p_team_name        text    DEFAULT NULL,
  p_role_label       text    DEFAULT NULL
)
RETURNS SETOF public.moksilgi_plans
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH scoped AS (
    -- 권한 범위. OR로 묶지 않고 둘로 나눠야 회원 목록 쪽이 profile_id 인덱스를 쓴다.
    SELECT mp.* FROM public.moksilgi_plans mp
    WHERE COALESCE(p_all_profiles, false)
    UNION ALL
    SELECT mp.* FROM public.moksilgi_plans mp
    WHERE NOT COALESCE(p_all_profiles, false)
      AND mp.profile_id = ANY (COALESCE(p_profile_ids, ARRAY[]::uuid[]))
  )
  SELECT mp.*
  FROM scoped mp
  LEFT JOIN public.profiles p
    ON p.id = mp.profile_id
   AND p.deleted_at IS NULL
  LEFT JOIN public.regions r
    ON r.id = p.region_id
  WHERE
    -- 검색어(작성자·회원 이름·이메일). 패턴 특수문자(\ % _)는 글자 그대로 찾는다.
    (NULLIF(btrim(p_search), '') IS NULL
      OR mp.author_name ILIKE '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      OR p.display_name ILIKE '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      OR p.full_name    ILIKE '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      OR p.email        ILIKE '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%')
    -- 지역(화면 표시 값 기준)
    AND (NULLIF(btrim(p_region_name), '') IS NULL
      OR (CASE WHEN p.region_id IS NOT NULL THEN COALESCE(r.name, mp.region_name) ELSE mp.region_name END)
         ILIKE '%' || replace(replace(replace(btrim(p_region_name), '\', '\\'), '%', '\%'), '_', '\_') || '%')
    -- 세대(화면 표시 값 기준)
    AND (NULLIF(btrim(p_generation_label), '') IS NULL
      OR (CASE WHEN p.generation_number IS NOT NULL AND p.generation_number <> 0
               THEN p.generation_number::text || '세대'
               ELSE mp.generation_label END)
         ILIKE '%' || replace(replace(replace(btrim(p_generation_label), '\', '\\'), '%', '\%'), '_', '\_') || '%')
    -- 팀·역할(기획안 값)
    AND (NULLIF(btrim(p_team_name), '') IS NULL
      OR mp.team_name ILIKE '%' || replace(replace(replace(btrim(p_team_name), '\', '\\'), '%', '\%'), '_', '\_') || '%')
    AND (NULLIF(btrim(p_role_label), '') IS NULL
      OR mp.role_label ILIKE '%' || replace(replace(replace(btrim(p_role_label), '\', '\\'), '%', '\%'), '_', '\_') || '%');
$$;

COMMENT ON FUNCTION public.get_moksilgi_plans_in_scope(uuid[], boolean, text, text, text, text, text) IS
  '목실기 기획안을 권한 범위(회원 목록 또는 전체)와 검색 조건으로 걸러 돌려준다. 앱 서버(service_role) 전용. 0077.';

REVOKE ALL ON FUNCTION public.get_moksilgi_plans_in_scope(uuid[], boolean, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_moksilgi_plans_in_scope(uuid[], boolean, text, text, text, text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_moksilgi_plans_in_scope(uuid[], boolean, text, text, text, text, text) TO service_role;
