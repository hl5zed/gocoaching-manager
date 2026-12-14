-- 회원이 삭제(익명화)되면 그 회원의 목실기 기획안과 코칭 관계를 자동으로 정리한다.
--
-- 배경:
--   회원 삭제는 앱 화면이 아니라 SQL로 직접 처리되어 왔다(profiles.status = 'anonymized',
--   profiles.deleted_at 채움). 이때 목실기 기획안은 살아 있고, 코칭 관계는 deleted_at/ended_at만
--   채워지고 status는 'active'로 남아, 진행현황 화면에 삭제된 회원이 계속 보였다.
--
-- 동작 (profiles 행이 아래처럼 바뀔 때만 실행):
--   - status가 'anonymized'로 바뀌었거나
--   - deleted_at이 비어 있다가 채워졌을 때
--   1) 그 회원의 목실기 기획안(moksilgi_plans) 중 삭제 안 된 것에 deleted_at을 채운다.
--      영역·세부 목표·월간 기록·월 요약은 지우지 않는다(코칭 기록 보존, 되돌리기 가능).
--   2) 그 회원이 코치 또는 코치이인 코칭 관계 중 'active'/'paused'인 것을 'ended'로 바꾸고,
--      ended_at이 비어 있으면 채운다. 관계의 deleted_at은 건드리지 않는다.
--
-- 바꾸지 않는 것: 프로필 생성·초대 수락·역할 부여·로그인 흐름, user_roles, RLS 정책,
--   기존 테이블 구조, enum 값.
--
-- 관리자가 로그인한 상태(RLS 적용)에서 프로필을 바꿔도 정리가 빠지지 않도록 SECURITY DEFINER로 실행한다.
-- 다시 실행해도 안전하다(CREATE OR REPLACE + 트리거 존재 확인).

CREATE OR REPLACE FUNCTION public.fn_cleanup_on_profile_anonymize()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
BEGIN
  IF NOT (
    (NEW.status = 'anonymized' AND OLD.status IS DISTINCT FROM 'anonymized')
    OR (NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL)
  ) THEN
    RETURN NEW;
  END IF;

  UPDATE public.moksilgi_plans
  SET deleted_at = v_now,
      updated_at = v_now
  WHERE profile_id = NEW.id
    AND deleted_at IS NULL;

  UPDATE public.coaching_relationships
  SET status = 'ended',
      ended_at = COALESCE(ended_at, v_now),
      updated_at = v_now
  WHERE (coach_profile_id = NEW.id OR coachee_profile_id = NEW.id)
    AND status IN ('active', 'paused');

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cleanup_on_profile_anonymize() FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgname = 'trg_profiles_cleanup_on_anonymize'
  ) THEN
    CREATE TRIGGER trg_profiles_cleanup_on_anonymize
      AFTER UPDATE OF status, deleted_at ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.fn_cleanup_on_profile_anonymize();
  END IF;
END $$;
