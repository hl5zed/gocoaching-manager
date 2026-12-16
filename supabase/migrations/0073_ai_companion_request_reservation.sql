-- =============================================================================
-- Migration: 0073_ai_companion_request_reservation.sql
-- Project:   GOThriveCoaching
-- Purpose:   AI 동반자 일일 응답 횟수를 DB 트랜잭션으로 먼저 차지(선점)하고,
--            요청 ID(멱등성 키)로 같은 요청이 두 번 처리되지 않게 한다. ([Medium] 15 2단계)
--
-- 배경:
--   route.ts가 오늘 응답 수를 센 뒤 외부 AI 호출이 끝나고 나서야 응답을 저장해,
--   잔여 1회인 회원이 여러 기기에서 동시에 보내면 모두 통과했다.
--   응답을 못 받은 회원이 다시 보내면 같은 질문이 다시 처리되고 횟수도 다시 쓰였다.
--
-- 바뀌는 것:
--   1) ai_companion_requests 표 추가 (처리 중 요청·멱등성 기록, 대화 내용은 저장하지 않음)
--      - (profile_id, request_id) 고유 인덱스
--      - RLS 사용, 정책 없음 + anon·authenticated 권한 회수: 회원이 직접 읽거나 상태를 바꿔
--        횟수를 되돌릴 수 없다. 아래 함수(service_role 전용)로만 다룬다.
--   2) reserve_ai_companion_request: 회원·날짜 단위 트랜잭션 잠금 후
--        사용량 = 그날 저장된 응답(assistant) 수 + 2분 안의 처리 중(pending) 요청 수
--      로 한도를 확인하고 선점한다. 결과: reserved / limit_reached / in_progress / completed.
--      같은 요청 ID가 failed이거나 2분 넘게 pending이면 새 attempt_id로 다시 선점한다.
--   3) complete_ai_companion_request: 한 트랜잭션에서 질문·응답 메시지를 저장하고 completed로 바꾼다.
--      attempt_id가 맞고 pending일 때만 저장한다(오래된 시도가 늦게 끝나 중복 저장되는 것 방지).
--   4) release_ai_companion_request: AI 호출 실패 시 failed로 바꿔 선점한 횟수를 돌려준다.
--
-- 그대로인 것: ai_companion_messages 표 구조·RLS·CHECK, 일일 한도 값(앱 환경변수), 기존 대화 데이터.
--   사용량은 여전히 응답 메시지 수를 세므로 기존 데이터 이전이 필요 없다.
-- 실행 권한: 함수 3개 모두 service_role만 (SECURITY INVOKER, 0071과 같은 방식).
-- 롤백 (앱을 이전 커밋으로 되돌린 뒤):
--   DROP FUNCTION public.release_ai_companion_request(uuid, uuid, uuid);
--   DROP FUNCTION public.complete_ai_companion_request(uuid, uuid, uuid, text, text, text, text, integer, integer);
--   DROP FUNCTION public.reserve_ai_companion_request(uuid, uuid, date, integer);
--   DROP TABLE public.ai_companion_requests;
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ai_companion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  user_local_date date NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  assistant_message_id uuid NULL
    REFERENCES public.ai_companion_messages(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_companion_requests_status_check CHECK (
    status IN ('pending', 'completed', 'failed')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_companion_requests_profile_request
  ON public.ai_companion_requests (profile_id, request_id);

CREATE INDEX IF NOT EXISTS ai_companion_requests_pending_idx
  ON public.ai_companion_requests (profile_id, user_local_date)
  WHERE status = 'pending';

ALTER TABLE public.ai_companion_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_companion_requests FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_companion_requests FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.ai_companion_requests TO service_role;

-- -----------------------------------------------------------------------------
-- 1) 선점
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_ai_companion_request(
  p_profile_id uuid,
  p_request_id uuid,
  p_user_local_date date,
  p_max_daily integer
)
RETURNS TABLE (
  outcome text,
  attempt_id uuid,
  remaining_today integer,
  answer text,
  answer_model text,
  answer_provider text
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_stale_before timestamptz := now() - interval '2 minutes';
  v_existing public.ai_companion_requests%ROWTYPE;
  v_used integer;
  v_attempt_id uuid := gen_random_uuid();
BEGIN
  IF p_profile_id IS NULL OR p_request_id IS NULL OR p_user_local_date IS NULL
     OR p_max_daily IS NULL OR p_max_daily < 1 THEN
    RAISE EXCEPTION 'AI_COMPANION_RESERVE_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  -- 같은 회원·같은 날짜의 선점은 한 줄로 처리한다(동시 요청 직렬화).
  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      'ai_companion_quota:' || p_profile_id::text || ':' || p_user_local_date::text,
      0
    )
  );

  SELECT r.* INTO v_existing
  FROM public.ai_companion_requests r
  WHERE r.profile_id = p_profile_id
    AND r.request_id = p_request_id
  FOR UPDATE;

  v_used := (
    SELECT count(*)::integer
    FROM public.ai_companion_messages m
    WHERE m.profile_id = p_profile_id
      AND m.role = 'assistant'
      AND m.user_local_date = p_user_local_date
      AND m.deleted_at IS NULL
  ) + (
    SELECT count(*)::integer
    FROM public.ai_companion_requests r
    WHERE r.profile_id = p_profile_id
      AND r.user_local_date = p_user_local_date
      AND r.status = 'pending'
      AND r.updated_at > v_stale_before
      AND r.request_id <> p_request_id
  );

  IF v_existing.id IS NOT NULL THEN
    -- 이미 끝난 요청: 저장된 응답을 그대로 돌려준다(AI를 다시 부르지 않음).
    IF v_existing.status = 'completed' THEN
      outcome := 'completed';
      attempt_id := v_existing.attempt_id;
      remaining_today := GREATEST(p_max_daily - v_used, 0);
      SELECT m.content, m.model, m.provider
        INTO answer, answer_model, answer_provider
      FROM public.ai_companion_messages m
      WHERE m.id = v_existing.assistant_message_id
        AND m.deleted_at IS NULL;
      RETURN NEXT;
      RETURN;
    END IF;

    -- 아직 처리 중인 같은 요청
    IF v_existing.status = 'pending' AND v_existing.updated_at > v_stale_before THEN
      outcome := 'in_progress';
      attempt_id := NULL;
      remaining_today := GREATEST(p_max_daily - v_used - 1, 0);
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  IF v_used >= p_max_daily THEN
    outcome := 'limit_reached';
    attempt_id := NULL;
    remaining_today := 0;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    -- failed 이거나 2분 넘게 pending인 같은 요청: 새 시도로 다시 선점
    UPDATE public.ai_companion_requests r
    SET status = 'pending',
        attempt_id = v_attempt_id,
        user_local_date = p_user_local_date,
        assistant_message_id = NULL,
        updated_at = now()
    WHERE r.id = v_existing.id;
  ELSE
    INSERT INTO public.ai_companion_requests (
      profile_id, request_id, attempt_id, user_local_date, status
    )
    VALUES (
      p_profile_id, p_request_id, v_attempt_id, p_user_local_date, 'pending'
    );
  END IF;

  outcome := 'reserved';
  attempt_id := v_attempt_id;
  remaining_today := GREATEST(p_max_daily - v_used - 1, 0);
  RETURN NEXT;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2) 완료: 질문·응답 저장 + completed 를 한 트랜잭션으로
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_ai_companion_request(
  p_profile_id uuid,
  p_request_id uuid,
  p_attempt_id uuid,
  p_user_message text,
  p_assistant_message text,
  p_provider text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_request public.ai_companion_requests%ROWTYPE;
  v_assistant_message_id uuid;
BEGIN
  IF p_profile_id IS NULL OR p_request_id IS NULL OR p_attempt_id IS NULL
     OR coalesce(btrim(p_user_message), '') = ''
     OR coalesce(btrim(p_assistant_message), '') = ''
     OR p_provider IS NULL THEN
    RAISE EXCEPTION 'AI_COMPANION_COMPLETE_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  SELECT r.* INTO v_request
  FROM public.ai_companion_requests r
  WHERE r.profile_id = p_profile_id
    AND r.request_id = p_request_id
  FOR UPDATE;

  IF v_request.id IS NULL
     OR v_request.status <> 'pending'
     OR v_request.attempt_id <> p_attempt_id THEN
    RAISE EXCEPTION 'AI_COMPANION_REQUEST_NOT_PENDING' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.ai_companion_messages (
    profile_id, role, content, provider, user_local_date
  )
  VALUES (
    p_profile_id, 'user', p_user_message, p_provider, v_request.user_local_date
  );

  INSERT INTO public.ai_companion_messages (
    profile_id, role, content, provider, model,
    input_tokens, output_tokens, user_local_date
  )
  VALUES (
    p_profile_id, 'assistant', p_assistant_message, p_provider, p_model,
    p_input_tokens, p_output_tokens, v_request.user_local_date
  )
  RETURNING id INTO v_assistant_message_id;

  UPDATE public.ai_companion_requests r
  SET status = 'completed',
      assistant_message_id = v_assistant_message_id,
      updated_at = now()
  WHERE r.id = v_request.id;

  RETURN v_assistant_message_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3) 해제: AI 호출 실패 시 선점 반환
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.release_ai_companion_request(
  p_profile_id uuid,
  p_request_id uuid,
  p_attempt_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.ai_companion_requests r
  SET status = 'failed',
      updated_at = now()
  WHERE r.profile_id = p_profile_id
    AND r.request_id = p_request_id
    AND r.attempt_id = p_attempt_id
    AND r.status = 'pending';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_ai_companion_request(uuid, uuid, date, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reserve_ai_companion_request(uuid, uuid, date, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_companion_request(uuid, uuid, date, integer) TO service_role;

REVOKE ALL ON FUNCTION public.complete_ai_companion_request(uuid, uuid, uuid, text, text, text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.complete_ai_companion_request(uuid, uuid, uuid, text, text, text, text, integer, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_ai_companion_request(uuid, uuid, uuid, text, text, text, text, integer, integer) TO service_role;

REVOKE ALL ON FUNCTION public.release_ai_companion_request(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_ai_companion_request(uuid, uuid, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_ai_companion_request(uuid, uuid, uuid) TO service_role;

-- 적용 후 확인:
--   SELECT proname FROM pg_proc WHERE proname LIKE '%ai_companion_request%';
--   SELECT indexname FROM pg_indexes WHERE tablename = 'ai_companion_requests';
-- =============================================================================
