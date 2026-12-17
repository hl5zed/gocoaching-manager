-- =============================================================================
-- Migration: 0077_moksilgi_plans_for_profiles.sql
-- Project:   GOThriveCoaching
-- Purpose:   목실기 기획안 조회에서 "볼 수 있는 회원" 목록을 요청 주소(URL) 대신
--            요청 본문으로 넘긴다.
--
-- 배경:
--   진행 현황과 대시보드 요약은 기획안을 .in("profile_id", [...])로 조회했다.
--   이 목록은 요청 주소에 그대로 들어가므로, 범위 인원이 1,000명이면 주소가 약 39,000자가 되어
--   배포 환경의 요청 길이 한도에 걸릴 수 있다.
--   대시보드 대체 조회(getCoachMakerMoksilgiDashboardSummary)는 이를 피하려고
--   200명이 넘으면 서비스 전체 기획안을 읽은 뒤 메모리에서 걸렀다.
--
-- 바뀌는 것:
--   get_moksilgi_plans_for_profiles(p_profile_ids uuid[]) 함수를 추가한다.
--   앱은 supabase.rpc(...)로 이 함수를 부르고(POST 본문으로 회원 목록 전달),
--   검색·정렬·페이지 조건은 지금처럼 결과에 붙인다(짧은 주소 조건).
--   - SECURITY INVOKER, service_role만 실행 가능(앱 서버 전용). anon·authenticated는 실행 불가.
--   - LANGUAGE sql 한 문장 + SET 절 없음 → 바깥 조건(정렬·페이지·검색)이 함수 안으로 합쳐져
--     인덱스(idx_moksilgi_plans_profile_id 등)를 그대로 쓴다. 그래서 이름을 모두 public.으로 적는다.
--
-- 그대로인 것: moksilgi_plans 표·RLS·인덱스, 0060의 함수들.
--
-- 배포 순서: 이 마이그레이션을 운영 DB에 먼저 적용한 뒤 앱 코드를 배포한다.
--   (코드가 먼저 나가면 목실기 진행 현황과 대시보드 요약이 "함수 없음" 오류로 실패한다.)
--
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 적용 후 확인:
--   SELECT proname FROM pg_proc WHERE proname = 'get_moksilgi_plans_for_profiles';
--   -- PostgREST가 새 함수를 바로 보도록(보통 자동이지만 필요하면):
--   NOTIFY pgrst, 'reload schema';
--
-- 롤백:
--   앱 코드를 이전 버전으로 되돌린 뒤
--   DROP FUNCTION IF EXISTS public.get_moksilgi_plans_for_profiles(uuid[]);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.get_moksilgi_plans_for_profiles(p_profile_ids uuid[])
RETURNS SETOF public.moksilgi_plans
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT mp.*
  FROM public.moksilgi_plans mp
  WHERE mp.profile_id = ANY (COALESCE(p_profile_ids, ARRAY[]::uuid[]));
$$;

COMMENT ON FUNCTION public.get_moksilgi_plans_for_profiles(uuid[]) IS
  '목실기 기획안 중 주어진 회원들의 것만 돌려준다. 회원 목록을 요청 본문으로 받아 URL 길이 한도를 피한다(service_role 전용).';

REVOKE ALL ON FUNCTION public.get_moksilgi_plans_for_profiles(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_moksilgi_plans_for_profiles(uuid[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_moksilgi_plans_for_profiles(uuid[]) TO service_role;

-- End of 0077_moksilgi_plans_for_profiles.sql
