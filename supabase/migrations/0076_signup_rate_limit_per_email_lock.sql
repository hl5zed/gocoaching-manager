-- =============================================================================
-- Migration: 0076_signup_rate_limit_per_email_lock.sql
-- Project:   GOThriveCoaching
-- Purpose:   가입 신청 제한 검사가 전역 잠금 하나로 모든 신청을 한 줄로 세우던 문제를 고친다.
--
-- 배경 (0058):
--   fn_signup_requests_rate_limit()이 pg_advisory_xact_lock(hashtext('signup_requests_rate_limit'))
--   하나로 모든 가입 신청 INSERT를 직렬화했다. 여러 나라에서 신청이 동시에 몰리면
--   서로 관계없는 신청도 이 잠금을 기다린다.
--   또 이메일 건수 검사(WHERE lower(trim(email)) = ...)가 기존 인덱스(lower(email))와
--   식이 달라 인덱스를 못 쓰고, 표가 커질수록 잠금을 잡은 채 전체를 읽게 된다.
--
-- 바뀌는 것:
--   1) 전역 잠금을 없애고, 이메일별 잠금만 잡는다.
--      같은 이메일의 동시 신청끼리만 줄을 서므로 "이메일 24시간 3건" 제한은 계속 정확하다.
--      다른 이메일의 신청은 서로 기다리지 않는다.
--   2) 전체 상한(global_limit_per_10min)은 비상 차단 용도로만 둔다. 잠금 없이 세므로
--      동시 요청이 몰리면 상한을 조금 넘을 수 있다(정확한 상한이 목적이 아님).
--   3) 이메일 건수 검사에 맞는 인덱스를 추가한다: (lower(trim(email)), created_at).
--
-- 그대로인 것:
--   - 같은 이메일 24시간 3건 제한, 일시 중지 스위치(signups_paused), 전체 상한 설정 표
--   - 거절 오류 코드 PT429 + 메시지 SIGNUP_RATE_LIMITED (SignupForm 안내 문구 그대로 작동)
--   - 트리거(trg_signup_requests_rate_limit), signup_requests 컬럼·RLS·제약, 화면 코드
--
-- 다시 실행해도 안전하다(IF NOT EXISTS / CREATE OR REPLACE).
--
-- 운영 DB 적용 전 확인 (Supabase SQL 편집기):
--   -- 0058이 적용됐는지: 설정 표가 있고, 함수 본문에 전역 잠금 문자열이 있는지
--   SELECT * FROM public.signup_rate_limit_settings;
--   SELECT position('signup_requests_rate_limit' in pg_get_functiondef('public.fn_signup_requests_rate_limit'::regproc)) > 0
--     AS has_global_lock;
--   -- 최근 7일 10분 단위 최대 신청 수(정책 값 정할 때 참고)
--   SELECT max(c) FROM (
--     SELECT count(*) c FROM public.signup_requests
--     WHERE created_at > now() - interval '7 days'
--     GROUP BY date_trunc('hour', created_at), floor(extract(minute FROM created_at) / 10)
--   ) t;
--
-- 적용 후 확인:
--   SELECT position('signup_rl_email:' in pg_get_functiondef('public.fn_signup_requests_rate_limit'::regproc)) > 0
--     AS has_email_lock;
--   SELECT indexname FROM pg_indexes WHERE indexname = 'idx_signup_requests_email_trim_created_at';
--
-- 롤백 (0058 동작으로 되돌리기):
--   0058 파일의 CREATE OR REPLACE FUNCTION 부분을 다시 실행한 뒤
--   DROP INDEX IF EXISTS public.idx_signup_requests_email_trim_created_at;
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_signup_requests_email_trim_created_at
  ON public.signup_requests (lower(trim(email)), created_at DESC);

CREATE OR REPLACE FUNCTION public.fn_signup_requests_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paused boolean;
  v_global_limit integer;
  v_email_key text;
  v_email_count integer;
  v_recent_count integer;
BEGIN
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

  v_email_key := lower(trim(NEW.email));

  -- 같은 이메일의 동시 신청끼리만 줄을 세운다(다른 이메일은 기다리지 않음).
  -- 잠금은 이 INSERT의 트랜잭션이 끝나면 자동으로 풀린다.
  PERFORM pg_advisory_xact_lock(hashtext('signup_rl_email:' || coalesce(v_email_key, '')));

  SELECT count(*)
  INTO v_email_count
  FROM public.signup_requests
  WHERE lower(trim(email)) = v_email_key
    AND created_at > now() - interval '24 hours';

  IF v_email_count >= 3 THEN
    RAISE EXCEPTION 'SIGNUP_RATE_LIMITED: too many requests for this email'
      USING ERRCODE = 'PT429';
  END IF;

  -- 비상 차단용 전체 상한. 잠금 없이 세므로 동시 요청에서는 조금 넘을 수 있다.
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

-- End of 0076_signup_rate_limit_per_email_lock.sql
