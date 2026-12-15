-- =============================================================================
-- Migration: 0058_signup_rate_limit_emergency_switch.sql
-- Project:   GOThriveCoaching
-- Purpose:   0057의 가입 신청 전체 제한(10분 20건)이 정상 신청까지 막는 문제를 고친다.
--
-- 배경:
--   0057은 이메일별 제한과 별개로 "전체 신청 10분 20건"을 넘으면 거절했다.
--   국가·기관을 구분하지 않아, 출시 직후 한 나라에서 신청이 몰리면
--   다른 나라의 정상 신청도 막혔다(시간당 약 120건 상한).
--   또 동시에 들어온 요청은 서로를 세지 못해 상한이 정확히 지켜지지 않았다.
--
-- 바뀌는 것:
--   1) 전체 제한을 "비상 차단" 용도로 바꾼다. 기본 10분 300건(평소에는 걸리지 않는 값).
--      값은 아래 설정 표에서 SQL로 바꿀 수 있다.
--   2) 가입 신청 일시 중지 스위치(signups_paused)를 둔다. 켜면 모든 신청을 거절한다.
--   3) 트랜잭션 잠금(pg_advisory_xact_lock)으로 신청 검사를 한 줄로 세워
--      동시 요청에서도 상한이 정확히 지켜지게 한다(트랜잭션이 짧아 지연은 무시할 수준).
--
-- 그대로인 것:
--   - 같은 이메일 24시간 3건 제한
--   - 거절 오류 코드 PT429 + 메시지 SIGNUP_RATE_LIMITED (SignupForm 안내 문구 그대로 작동)
--   - signup_requests 컬럼·RLS·제약, 승인/반려 흐름, 초대·프로필·역할 흐름, 화면 코드
--
-- 설정 표(signup_rate_limit_settings)는 RLS를 켜고 정책을 두지 않는다.
--   → 앱(anon·authenticated)에서는 읽기·쓰기 불가, SQL 편집기(관리자)와 이 트리거만 사용.
--
-- 운영 사용법 (Supabase SQL 편집기):
--   -- 가입 신청 일시 중지 / 재개
--   UPDATE public.signup_rate_limit_settings SET signups_paused = true,  updated_at = now() WHERE id;
--   UPDATE public.signup_rate_limit_settings SET signups_paused = false, updated_at = now() WHERE id;
--   -- 비상 차단 상한 변경 (10분당 건수)
--   UPDATE public.signup_rate_limit_settings SET global_limit_per_10min = 500, updated_at = now() WHERE id;
--   -- 현재 값 확인
--   SELECT * FROM public.signup_rate_limit_settings;
--
-- 다시 실행해도 안전하다(IF NOT EXISTS / ON CONFLICT / CREATE OR REPLACE).
--
-- 롤백 (0057 동작으로 되돌리기):
--   0057 파일의 CREATE OR REPLACE FUNCTION 부분을 다시 실행한 뒤
--   DROP TABLE IF EXISTS public.signup_rate_limit_settings;
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.signup_rate_limit_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  signups_paused boolean NOT NULL DEFAULT false,
  global_limit_per_10min integer NOT NULL DEFAULT 300
    CHECK (global_limit_per_10min > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.signup_rate_limit_settings IS
  '가입 신청 비상 차단 설정(1행 고정). signups_paused=true면 모든 신청 거절, global_limit_per_10min은 전체 10분 상한.';

INSERT INTO public.signup_rate_limit_settings (id)
VALUES (true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.signup_rate_limit_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.signup_rate_limit_settings FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_signup_requests_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paused boolean;
  v_global_limit integer;
  v_email_count integer;
  v_recent_count integer;
BEGIN
  -- 동시 요청이 서로의 건수를 못 보는 문제를 막기 위해 검사를 한 줄로 세운다.
  -- 잠금은 이 INSERT의 트랜잭션이 끝나면 자동으로 풀린다.
  PERFORM pg_advisory_xact_lock(hashtext('signup_requests_rate_limit'));

  SELECT s.signups_paused, s.global_limit_per_10min
  INTO v_paused, v_global_limit
  FROM public.signup_rate_limit_settings s
  WHERE s.id;

  -- 설정 행이 없으면 기본값으로 동작한다.
  v_paused := coalesce(v_paused, false);
  v_global_limit := coalesce(v_global_limit, 300);

  IF v_paused THEN
    RAISE EXCEPTION 'SIGNUP_RATE_LIMITED: signups are paused'
      USING ERRCODE = 'PT429';
  END IF;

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

  IF v_recent_count >= v_global_limit THEN
    RAISE EXCEPTION 'SIGNUP_RATE_LIMITED: too many requests'
      USING ERRCODE = 'PT429';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_signup_requests_rate_limit() FROM PUBLIC;

-- 트리거(trg_signup_requests_rate_limit)는 0057에서 만든 것을 그대로 쓴다.
-- 함수 본문만 바뀌므로 트리거를 다시 만들 필요가 없다.

-- 적용 후 확인:
--   SELECT * FROM public.signup_rate_limit_settings;
--   SELECT tgname FROM pg_trigger WHERE tgname = 'trg_signup_requests_rate_limit';
-- =============================================================================
-- End of 0058_signup_rate_limit_emergency_switch.sql
-- =============================================================================
