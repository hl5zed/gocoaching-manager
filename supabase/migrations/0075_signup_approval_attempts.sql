-- =============================================================================
-- Migration: 0075_signup_approval_attempts.sql
-- Project:   GOThriveCoaching
-- Purpose:   가입 승인 시도마다 처리 기록을 남겨, 중간에 끊긴 승인이 남긴
--            인증 계정·선점을 나중에 자동으로 정리할 수 있게 한다. ([High] 01 3단계)
--
-- 배경:
--   승인은 인증 계정(Supabase Auth)을 먼저 만들고 0074 함수로 프로필·역할·승인을 확정한다.
--   인증 계정 생성 응답이 유실되거나, 서버가 중간에 꺼지거나, 정리(계정 삭제)가 실패하면
--   프로필 없는 인증 계정과 선점이 남았고 이를 찾아 정리하는 장치가 없었다.
--
-- 바뀌는 것:
--   signup_approval_attempts 표 추가.
--   - 앱이 인증 계정을 만들기 전에 인증 계정 ID·프로필 ID(앱이 미리 정함)·선점 시각을 기록한다.
--   - status: creating(처리 중) → completed(승인 확정) / cleaned(남은 계정 정리 끝)
--   - 정리 작업(앱)은 10분 넘게 creating인 기록을 찾아, 프로필이 있으면 completed,
--     없으면 선점 해제·인증 계정 삭제 후 cleaned로 바꾼다. 실패하면 횟수·오류를 남긴다.
--   - RLS 사용, 정책 없음 + anon·authenticated 권한 회수: service_role(서버)만 다룬다.
--
-- 그대로인 것: 0074 함수, signup_requests·profiles·user_roles 표와 RLS, 반려·초대 흐름.
--
-- 다시 실행해도 안전하다(IF NOT EXISTS).
--
-- 롤백 (앱을 이 표를 쓰기 전 커밋으로 되돌린 뒤):
--   DROP TABLE IF EXISTS public.signup_approval_attempts;
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.signup_approval_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signup_request_id uuid NOT NULL
    REFERENCES public.signup_requests(id) ON DELETE CASCADE,
  claimed_at timestamptz NOT NULL,
  admin_profile_id uuid NULL
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  auth_user_id uuid NOT NULL,
  profile_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'creating',
  cleanup_attempts integer NOT NULL DEFAULT 0,
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT signup_approval_attempts_status_check CHECK (
    status IN ('creating', 'completed', 'cleaned')
  )
);

COMMENT ON TABLE public.signup_approval_attempts IS
  '가입 승인 처리 기록(0075). 끊긴 승인이 남긴 인증 계정·선점을 정리하는 데 쓴다. service_role 전용.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_signup_approval_attempts_auth_user
  ON public.signup_approval_attempts (auth_user_id);

CREATE INDEX IF NOT EXISTS signup_approval_attempts_creating_idx
  ON public.signup_approval_attempts (created_at)
  WHERE status = 'creating';

CREATE INDEX IF NOT EXISTS signup_approval_attempts_request_idx
  ON public.signup_approval_attempts (signup_request_id);

ALTER TABLE public.signup_approval_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signup_approval_attempts FROM PUBLIC;
REVOKE ALL ON TABLE public.signup_approval_attempts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.signup_approval_attempts TO service_role;
