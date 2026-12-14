-- 0054·0055 회원 삭제(익명화) 자동 정리에 행동 노트 이름과 열린 목표·행동 노트 정리를 더한다.
--
-- 배경:
--   2026-12-14 검토에서 익명화된 회원을 대상으로 한 행동 노트(coach_action_notes)의
--   target_name에 이름 글자가 남아 있고, 진행 중인 목표(goals)와 행동 노트가 열린 채로
--   남아 있는 것을 확인해 수동으로 정리했다. 앞으로는 자동으로 정리한다.
--
-- 추가 동작 (0054와 같은 조건: status가 'anonymized'로 바뀌거나 deleted_at이 채워질 때):
--   5) 그 회원을 대상으로 한 행동 노트의 target_name을 '익명화된 회원'으로 바꾼다.
--      target_name은 NOT NULL이라 지우지 않고 바꾼다. 삭제된 노트도 포함한다.
--      노트 본문(note)은 바꾸지 않는다.
--   6) 그 회원을 대상으로 한, 삭제 안 된 행동 노트 중 'open'/'in_progress'를 'archived'로 닫는다.
--   7) 그 회원의 삭제 안 된 목표 중 'active'/'paused'를 'archived'로 닫는다.
--      기록은 지우지 않는다.
--
-- 0054의 1) 기획안, 2) 코칭 관계, 0055의 3) 가입 신청, 4) AI 대화 정리는 그대로 유지한다.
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

  -- 5) 행동 노트 대상 이름
  UPDATE public.coach_action_notes
  SET target_name = '익명화된 회원',
      updated_at = v_now
  WHERE target_user_id = NEW.id
    AND target_name IS DISTINCT FROM '익명화된 회원';

  -- 6) 열린 행동 노트 닫기
  UPDATE public.coach_action_notes
  SET status = 'archived',
      updated_at = v_now
  WHERE target_user_id = NEW.id
    AND deleted_at IS NULL
    AND status IN ('open', 'in_progress');

  -- 7) 열린 목표 닫기
  UPDATE public.goals
  SET status = 'archived',
      updated_at = v_now
  WHERE profile_id = NEW.id
    AND deleted_at IS NULL
    AND status IN ('active', 'paused');

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_cleanup_on_profile_anonymize() FROM PUBLIC;
