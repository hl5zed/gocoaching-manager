-- =============================================================================
-- Migration: 0074_finalize_signup_approval.sql
-- Project:   GOThriveCoaching
-- Purpose:   가입 승인의 프로필 생성 + 역할 부여 + 신청 상태 확정을
--            한 트랜잭션으로 처리한다. ([High] 01 2단계)
--
-- 배경:
--   승인은 인증 계정 → 프로필 → 역할 → 신청 상태 변경을 앱이 각각 따로 요청했다.
--   중간 단계 실패나 응답 유실 때 앱이 역할·프로필을 지워 되돌려야 했고,
--   최종 저장 응답만 유실되면 정상 승인된 회원이 지워질 수 있었다(1단계에서 재조회로 완화).
--
-- 바뀌는 것:
--   finalize_signup_approval(
--     p_signup_request_id, p_claimed_at, p_admin_profile_id, p_profile_id, p_auth_user_id,
--     p_scope_type, p_scope_id, p_country_id, p_region_id, p_organization_id,
--     p_church_id, p_group_id)
--   한 트랜잭션 안에서:
--     1) 신청 행을 잠금(FOR UPDATE). 없거나 삭제됐으면 SIGNUP_APPROVAL_NOT_FOUND
--     2) 이미 같은 p_profile_id로 승인됐으면 'already_approved' 반환(응답 유실 후 재확인용)
--     3) 대기 중이 아니면 SIGNUP_APPROVAL_NOT_PENDING
--     4) 선점(approval_claimed_at·by)이 이 승인의 것이 아니면 SIGNUP_APPROVAL_CLAIM_LOST
--     5) 같은 이메일의 삭제되지 않은 프로필이 있으면 SIGNUP_APPROVAL_EMAIL_REGISTERED
--     6) 프로필 생성(id = p_profile_id, 이름·이메일·역할·언어는 신청 행 값)
--     7) 역할 생성(전체 범위면 scope_id NULL)
--     8) 신청을 approved로 확정하고 선점 칸 비움
--   하나라도 실패하면 전체가 되돌려진다. 그래서 앱은 실패 시 인증 계정만 정리하면 된다.
--   프로필 ID를 앱이 미리 정해 넘기므로, 응답이 유실돼도 신청 행의 created_profile_id로
--   이번 승인이 확정됐는지 알 수 있다.
--
-- 그대로인 것:
--   - 저장하는 프로필·역할 값(앱이 따로 넣던 값과 같음), 표 구조·제약·RLS 정책
--   - 선점(0059) 방식, 반려 흐름, 초대 흐름
--   - 역할별 허용 범위 확인과 최고관리자 확인은 앱이 호출 전에 한다.
--
-- 실행 권한: service_role만 실행할 수 있다(anon·authenticated는 막음).
-- SECURITY INVOKER라 호출한 역할의 권한으로 동작한다.
--
-- 다시 실행해도 안전하다(CREATE OR REPLACE).
--
-- 롤백 (앱을 이 함수를 쓰기 전 커밋으로 되돌린 뒤):
--   DROP FUNCTION IF EXISTS public.finalize_signup_approval(
--     uuid, timestamptz, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid, uuid, uuid);
-- =============================================================================

CREATE OR REPLACE FUNCTION public.finalize_signup_approval(
  p_signup_request_id uuid,
  p_claimed_at timestamptz,
  p_admin_profile_id uuid,
  p_profile_id uuid,
  p_auth_user_id uuid,
  p_scope_type text,
  p_scope_id uuid DEFAULT NULL,
  p_country_id uuid DEFAULT NULL,
  p_region_id uuid DEFAULT NULL,
  p_organization_id uuid DEFAULT NULL,
  p_church_id uuid DEFAULT NULL,
  p_group_id uuid DEFAULT NULL
)
RETURNS TABLE (
  approval_outcome text,
  approved_profile_id uuid
)
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_req public.signup_requests%ROWTYPE;
BEGIN
  IF p_signup_request_id IS NULL
    OR p_claimed_at IS NULL
    OR p_admin_profile_id IS NULL
    OR p_profile_id IS NULL
    OR p_auth_user_id IS NULL
    OR p_scope_type IS NULL
    OR (p_scope_type <> 'global' AND p_scope_id IS NULL)
  THEN
    RAISE EXCEPTION 'SIGNUP_APPROVAL_INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_req
  FROM public.signup_requests
  WHERE id = p_signup_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_req.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'SIGNUP_APPROVAL_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  -- 응답 유실 후 같은 승인을 다시 확인하는 경우: 이미 확정됐으면 그대로 알려 준다.
  IF v_req.status = 'approved' AND v_req.created_profile_id = p_profile_id THEN
    RETURN QUERY SELECT 'already_approved'::text, p_profile_id;
    RETURN;
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'SIGNUP_APPROVAL_NOT_PENDING' USING ERRCODE = 'P0001';
  END IF;

  IF v_req.approval_claimed_at IS DISTINCT FROM p_claimed_at
    OR v_req.approval_claimed_by IS DISTINCT FROM p_admin_profile_id
  THEN
    RAISE EXCEPTION 'SIGNUP_APPROVAL_CLAIM_LOST' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.email = v_req.email
      AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'SIGNUP_APPROVAL_EMAIL_REGISTERED' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.profiles (
    id,
    auth_user_id,
    full_name,
    display_name,
    email,
    primary_role,
    status,
    preferred_language,
    country_id,
    region_id,
    organization_id,
    church_id,
    group_id
  )
  VALUES (
    p_profile_id,
    p_auth_user_id,
    v_req.name,
    v_req.name,
    v_req.email,
    v_req.requested_role::public.system_role_enum,
    'active',
    COALESCE(v_req.requested_locale, 'ko'),
    p_country_id,
    p_region_id,
    p_organization_id,
    p_church_id,
    p_group_id
  );

  INSERT INTO public.user_roles (
    profile_id,
    role,
    scope_type,
    scope_id,
    granted_by,
    status,
    is_active
  )
  VALUES (
    p_profile_id,
    v_req.requested_role::public.system_role_enum,
    p_scope_type::public.scope_type_enum,
    CASE WHEN p_scope_type = 'global' THEN NULL ELSE p_scope_id END,
    p_admin_profile_id,
    'active',
    true
  );

  UPDATE public.signup_requests
  SET status = 'approved',
      reviewed_by = p_admin_profile_id,
      reviewed_at = now(),
      created_profile_id = p_profile_id,
      approval_claimed_at = NULL,
      approval_claimed_by = NULL,
      updated_at = now()
  WHERE id = p_signup_request_id;

  RETURN QUERY SELECT 'approved'::text, p_profile_id;
END;
$$;

COMMENT ON FUNCTION public.finalize_signup_approval(
  uuid, timestamptz, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid, uuid, uuid
) IS
  '가입 승인: 프로필 생성·역할 부여·신청 승인 확정을 한 트랜잭션으로 처리(0074, service_role 전용).';

REVOKE ALL ON FUNCTION public.finalize_signup_approval(
  uuid, timestamptz, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid, uuid, uuid
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.finalize_signup_approval(
  uuid, timestamptz, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid, uuid, uuid
) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_signup_approval(
  uuid, timestamptz, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid, uuid, uuid
) TO service_role;
