-- =============================================================================
-- Migration: 0057_signup_requests_rate_limit.sql
-- Project:   GOThriveCoaching
-- Purpose:   공개 가입 신청(signup_requests)에 요청 횟수 제한을 둔다.
--
-- 배경 (2026-12-14 배포 전 점검):
--   signup_requests는 비로그인(anon) 방문자가 브라우저에서 직접 INSERT한다.
--   길이 상한(0050)은 있지만 횟수 제한이 없어, anon key로 다른 이메일을 바꿔 가며
--   대량으로 넣으면 관리자 가입 신청 목록이 스팸으로 덮일 수 있었다.
--   화면의 숨김 칸(honeypot)은 브라우저에만 있어 API를 직접 호출하면 우회된다.
--
-- 동작 (INSERT 직전에 검사):
--   1) 같은 이메일(대소문자·앞뒤 공백 무시)로 최근 24시간 안에 3건 이상 있으면 거절
--   2) 전체 신청이 최근 10분 안에 20건 이상 있으면 거절
--   거절 시 SQLSTATE 'PT429'로 오류를 낸다. PostgREST가 HTTP 429로 돌려주고,
--   SignupForm은 이 코드(또는 메시지의 SIGNUP_RATE_LIMITED)를 보고 안내 문구를 보여 준다.
--
-- 바꾸지 않는 것: 컬럼, RLS 정책, 기존 제약, 승인/반려(UPDATE) 흐름, 초대·프로필·역할 흐름.
--
-- anon은 signup_requests를 SELECT할 수 없으므로 개수를 세기 위해 SECURITY DEFINER로 실행한다.
-- 동시에 들어온 요청은 1~2건 정도 상한을 넘을 수 있다(스팸 방지 목적이라 허용).
-- 다시 실행해도 안전하다(CREATE OR REPLACE + 존재 확인).
--
-- 롤백:
--   DROP TRIGGER IF EXISTS trg_signup_requests_rate_limit ON public.signup_requests;
--   DROP FUNCTION IF EXISTS public.fn_signup_requests_rate_limit();
--   DROP INDEX IF EXISTS public.idx_signup_requests_created_at;
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_signup_requests_created_at
  ON public.signup_requests (created_at DESC);

CREATE OR REPLACE FUNCTION public.fn_signup_requests_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email_count integer;
  v_recent_count integer;
BEGIN
  SELECT count(*)
  INTO v_email_count
  FROM public.signup_requests
  WHERE lower(trim(email)) = lower(trim(NEW.email))
    AND created_at > now() - interval '24 hours';

  IF v_email_count >= 3 THEN
    RAISE EXCEPTION 'SIGNUP_RATE_LIMITED: too many requests for this email'
      USING ERRCODE = 'PT429';
  END IF;

  SELECT count(*)
  INTO v_recent_count
  FROM public.signup_requests
  WHERE created_at > now() - interval '10 minutes';

  IF v_recent_count >= 20 THEN
    RAISE EXCEPTION 'SIGNUP_RATE_LIMITED: too many requests'
      USING ERRCODE = 'PT429';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_signup_requests_rate_limit() FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgname = 'trg_signup_requests_rate_limit'
      AND tgrelid = 'public.signup_requests'::regclass
  ) THEN
    CREATE TRIGGER trg_signup_requests_rate_limit
      BEFORE INSERT ON public.signup_requests
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_signup_requests_rate_limit();
  END IF;
END $$;

-- 적용 후 확인:
--   SELECT tgname FROM pg_trigger WHERE tgname = 'trg_signup_requests_rate_limit';
-- =============================================================================
-- End of 0057_signup_requests_rate_limit.sql
-- =============================================================================
