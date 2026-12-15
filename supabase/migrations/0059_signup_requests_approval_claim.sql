-- =============================================================================
-- Migration: 0059_signup_requests_approval_claim.sql
-- Project:   GOThriveCoaching
-- Purpose:   가입 신청 승인 중에 다른 관리자가 같은 신청을 반려하지 못하게
--            "승인 처리 중" 선점 칸을 추가한다.
--
-- 배경:
--   승인은 인증 계정 → 프로필 → 역할 → 신청 상태 변경 순서로 진행된다.
--   그 사이 다른 관리자가 반려를 먼저 확정하면 승인 쪽이 만든 계정을 지워야 했다.
--   signup_requests_review_state_chk가 '대기 중'일 때 reviewed_by·reviewed_at을
--   비워 두도록 강제해서 그 칸으로는 선점할 수 없으므로 전용 칸을 둔다.
--
-- 바뀌는 것:
--   1) approval_claimed_at / approval_claimed_by 칸 추가(기본 NULL).
--      승인 시작 시 앱(service role)이 기록하고, 승인·반려가 끝나면 비운다.
--      5분이 지난 선점은 앱이 만료된 것으로 보고 다시 처리할 수 있다.
--   2) '대기 중'이 아닌 신청은 선점 칸이 비어 있어야 한다(CHECK).
--   3) INSERT 때 선점 칸을 항상 비우는 트리거(비로그인 신청자가 값을 넣어
--      승인을 막지 못하게 함).
--
-- 그대로인 것:
--   - 기존 칸·제약·RLS 정책, 요청 횟수 제한 트리거(0057·0058)
--   - 프로필·역할 생성 내용, 초대 흐름, 화면 코드
--
-- 다시 실행해도 안전하다(IF NOT EXISTS / CREATE OR REPLACE).
--
-- 롤백:
--   DROP TRIGGER IF EXISTS trg_signup_requests_clear_approval_claim ON public.signup_requests;
--   DROP FUNCTION IF EXISTS public.signup_requests_clear_approval_claim();
--   ALTER TABLE public.signup_requests DROP CONSTRAINT IF EXISTS signup_requests_approval_claim_pending_chk;
--   ALTER TABLE public.signup_requests DROP COLUMN IF EXISTS approval_claimed_by;
--   ALTER TABLE public.signup_requests DROP COLUMN IF EXISTS approval_claimed_at;
--   (롤백 전에 앱 코드를 0059 이전 버전으로 되돌려야 승인·반려가 동작한다.)
-- =============================================================================

ALTER TABLE public.signup_requests
  ADD COLUMN IF NOT EXISTS approval_claimed_at timestamptz NULL;

ALTER TABLE public.signup_requests
  ADD COLUMN IF NOT EXISTS approval_claimed_by uuid NULL
    REFERENCES public.profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.signup_requests.approval_claimed_at IS
  '승인 처리를 시작한 시각(선점). 승인·반려가 끝나면 NULL. 5분 지나면 앱이 만료로 본다.';

COMMENT ON COLUMN public.signup_requests.approval_claimed_by IS
  '승인 처리를 시작한 관리자 profiles.id. 승인·반려가 끝나면 NULL.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'signup_requests_approval_claim_pending_chk'
  ) THEN
    ALTER TABLE public.signup_requests
    ADD CONSTRAINT signup_requests_approval_claim_pending_chk
      CHECK (
        status = 'pending'
        OR (approval_claimed_at IS NULL AND approval_claimed_by IS NULL)
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.signup_requests_clear_approval_claim()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.approval_claimed_at := NULL;
  NEW.approval_claimed_by := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_signup_requests_clear_approval_claim
  ON public.signup_requests;

CREATE TRIGGER trg_signup_requests_clear_approval_claim
  BEFORE INSERT ON public.signup_requests
  FOR EACH ROW EXECUTE FUNCTION public.signup_requests_clear_approval_claim();
