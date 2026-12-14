-- 0054 회원 삭제(익명화) 자동 정리에 가입 신청 개인정보와 AI 동반자 대화 정리를 더한다.
--
-- 배경:
--   0054는 기획안과 코칭 관계만 정리했다. 2026-12-14 검토에서 익명화된 회원의
--   가입 신청(signup_requests)에 실명·이메일이, AI 동반자 대화(ai_companion_messages)가
--   그대로 남아 있는 것을 확인해 수동으로 정리했다. 앞으로는 자동으로 정리한다.
--
-- 추가 동작 (0054와 같은 조건: status가 'anonymized'로 바뀌거나 deleted_at이 채워질 때):
--   3) 그 회원으로 만들어진 가입 신청의 이름·이메일을 대체 글자로 바꾼다.
--      두 칸은 NOT NULL·빈 값 금지라서 지우지 않고 바꾼다.
--      이름 → '익명화된 회원', 이메일 → 'anonymized-<신청 id 앞 8자리>@invalid.local'
--      (메일이 갈 수 없는 주소). 상태·회원 연결은 그대로 둔다.
--   4) 그 회원의 AI 동반자 대화 중 삭제 안 된 것에 deleted_at을 채운다.
--
-- 0054의 1) 기획안 soft-delete, 2) 코칭 관계 ended 처리는 그대로 유지한다.
-- 트리거(trg_profiles_cleanup_on_anonymize)는 그대로 두고 함수만 바꾼다.
-- 다시 실행해도 안전하다.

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

  -- 1) 목실기 기획안
  UPDATE public.moksilgi_plans
  SET deleted_at = v_now,
      updated_at = v_now
  WHERE profile_id = NEW.id
    AND deleted_at IS NULL;

  -- 2) 코칭 관계
  UPDATE public.coaching_relationships
  SET status = 'ended',
      ended_at = COALESCE(ended_at, v_now),
      updated_at = v_now
  WHERE (coach_profile_id = NEW.id OR coachee_profile_id = NEW.id)
    AND status IN ('active', 'paused');

  -- 3) 가입 신청 개인정보
  UPDATE public.signup_requests
  SET name = '익명화된 회원',
      email = 'anonymized-' || left(id::text, 8) || '@invalid.local',
      updated_at = v_now
  WHERE created_profile_id = NEW.id
    AND (name IS DISTINCT FROM '익명화된 회원' OR email NOT LIKE 'anonymized-%@invalid.local');

  -- 4) AI 동반자 대화
  UPDATE public.ai_companion_messages
  SET deleted_at = v_now
  WHERE profile_id = NEW.id
    AND deleted_at IS NULL;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cleanup_on_profile_anonymize() FROM PUBLIC;
