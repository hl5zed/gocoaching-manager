-- =============================================================================
-- Migration: 0067_accept_invitation_profile_fields_idempotent.sql
-- Project:   GOThriveCoaching
-- Purpose:   초대 수락 시 국가·직분·세대 저장까지 한 트랜잭션으로 처리하고,
--            같은 사람이 같은 초대를 다시 수락하면 이전 성공 결과를 돌려준다.
--            실행 권한을 service_role로 제한한다.
--
-- 배경 (코드 검토 [High] 10):
--   앱은 accept_invitation(수락·역할 부여) 뒤에 초대 상태 확인과
--   profiles 국가·직분·세대 UPDATE를 별도 요청으로 실행했다.
--   뒤 단계가 실패하면 수락은 이미 끝났는데 화면에는 오류가 나오고,
--   다시 수락하면 INVITE_ALREADY_USED가 되어 재시도할 수 없었다.
--
-- 바뀌는 것:
--   1) 인자 추가: p_country_id, p_ministry_position, p_generation_number
--      (기본값 NULL — 예전 5개 인자 호출도 그대로 동작)
--   2) 처음 수락: 역할 부여 뒤 같은 트랜잭션 안에서 프로필 세 항목 저장
--      (예전 앱 UPDATE와 같게 넘어온 값 그대로 저장). 실패하면 수락 전체가 되돌려짐.
--   3) 다시 수락: 이미 수락된 초대라도 accepted_by가 같은 로그인 계정의
--      프로필이면 같은 형태의 성공 결과를 돌려준다. 이때 세 항목은
--      비어 있는(NULL) 칸만 넘어온 값으로 채우고, 저장된 값은 덮어쓰지 않는다.
--      역할 부여·감사 기록은 다시 하지 않는다.
--      다른 사람이 수락한 초대는 예전처럼 INVITE_ALREADY_USED.
--   4) 초대받은 이메일과 p_email이 다르면 INVITE_EMAIL_MISMATCH
--      (예전에는 앱에서만 확인).
--   5) 실행 권한: service_role만 (PUBLIC·anon·authenticated 막음).
--      앱은 service_role 키로만 호출한다.
--
-- 그대로인 것:
--   - 초대 잠금(FOR UPDATE), 만료·취소 판정, 프로필 생성 기본값,
--     역할 부여 방식(ON CONFLICT), 감사 기록 내용, 반환 형태
--   - 표 구조·RLS 정책
--
-- 롤백: 0017의 함수 본문으로 되돌리려면 이 함수를 DROP 하고 0017을 다시 실행
--   DROP FUNCTION IF EXISTS public.accept_invitation(text, uuid, text, text, text, uuid, text, integer);
-- =============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.accept_invitation(text, uuid, text, text, text);

CREATE OR REPLACE FUNCTION public.accept_invitation(
  p_token text,
  p_auth_user_id uuid,
  p_email text,
  p_full_name text DEFAULT NULL,
  p_display_name text DEFAULT NULL,
  p_country_id uuid DEFAULT NULL,
  p_ministry_position text DEFAULT NULL,
  p_generation_number integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_token_hash text;
  v_now timestamptz := now();
  v_invitation invitations%ROWTYPE;
  v_accepted_invitation invitations%ROWTYPE;
  v_profile profiles%ROWTYPE;
  v_email text;
  v_display_name text;
  v_ministry_position text;
BEGIN
  IF p_token IS NULL OR btrim(p_token) = '' THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF p_auth_user_id IS NULL THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  v_email := lower(btrim(coalesce(p_email, '')));

  IF v_email = '' THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  v_display_name := nullif(btrim(coalesce(p_display_name, '')), '');

  IF v_display_name IS NULL THEN
    v_display_name := split_part(v_email, '@', 1);
  END IF;

  v_ministry_position := nullif(btrim(coalesce(p_ministry_position, '')), '');

  v_token_hash := encode(extensions.digest(btrim(p_token), 'sha256'), 'hex');

  -- FOR UPDATE is intentionally used instead of SKIP LOCKED so concurrent
  -- accepts wait and receive an accurate already-used result rather than a
  -- misleading not-found result.
  SELECT *
  INTO v_invitation
  FROM invitations
  WHERE token_hash = v_token_hash
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF lower(btrim(coalesce(v_invitation.invited_email, ''))) <> v_email THEN
    RAISE EXCEPTION 'INVITE_EMAIL_MISMATCH' USING ERRCODE = 'P0001';
  END IF;

  -- 이미 수락된 초대: 같은 로그인 계정의 프로필이 수락한 것이면 이전 성공 결과를 돌려준다.
  IF v_invitation.status = 'accepted' OR v_invitation.accepted_at IS NOT NULL THEN
    SELECT *
    INTO v_profile
    FROM profiles
    WHERE auth_user_id = p_auth_user_id
      AND deleted_at IS NULL
      AND status <> 'anonymized'
    LIMIT 1;

    IF NOT FOUND
      OR v_invitation.status <> 'accepted'
      OR v_invitation.accepted_by IS DISTINCT FROM v_profile.id THEN
      RAISE EXCEPTION 'INVITE_ALREADY_USED' USING ERRCODE = 'P0001';
    END IF;

    -- 비어 있는 칸만 채운다(저장된 값은 덮어쓰지 않음).
    IF (v_profile.country_id IS NULL AND p_country_id IS NOT NULL)
      OR (v_profile.ministry_position IS NULL AND v_ministry_position IS NOT NULL)
      OR (v_profile.generation_number IS NULL AND p_generation_number IS NOT NULL) THEN
      UPDATE profiles
      SET country_id = coalesce(country_id, p_country_id),
          ministry_position = coalesce(ministry_position, v_ministry_position),
          generation_number = coalesce(generation_number, p_generation_number)
      WHERE id = v_profile.id;
    END IF;

    RETURN jsonb_build_object(
      'invitation', to_jsonb(v_invitation),
      'profile_id', v_profile.id,
      'role', v_invitation.invited_role,
      'scope_type', v_invitation.scope_type,
      'scope_id', v_invitation.scope_id
    );
  END IF;

  IF v_invitation.status = 'expired' OR v_invitation.expires_at <= v_now THEN
    RAISE EXCEPTION 'INVITE_EXPIRED' USING ERRCODE = 'P0001';
  END IF;

  IF v_invitation.status = 'revoked' THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF v_invitation.status <> 'pending' THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_profile
  FROM profiles
  WHERE auth_user_id = p_auth_user_id
    AND deleted_at IS NULL
    AND status <> 'anonymized'
  LIMIT 1;

  IF NOT FOUND THEN
    BEGIN
      INSERT INTO profiles (
        auth_user_id,
        full_name,
        display_name,
        email,
        primary_role,
        status,
        preferred_language,
        timezone
      )
      VALUES (
        p_auth_user_id,
        nullif(btrim(coalesce(p_full_name, '')), ''),
        v_display_name,
        v_email,
        NULL,
        'active',
        'ko',
        'Asia/Bangkok'
      )
      RETURNING *
      INTO v_profile;
    EXCEPTION
      WHEN unique_violation THEN
        SELECT *
        INTO v_profile
        FROM profiles
        WHERE auth_user_id = p_auth_user_id
          AND deleted_at IS NULL
          AND status <> 'anonymized'
        LIMIT 1;

        IF NOT FOUND THEN
          RAISE;
        END IF;
    END;
  END IF;

  UPDATE invitations
  SET status = 'accepted',
      accepted_at = v_now,
      accepted_by = v_profile.id,
      updated_at = v_now
  WHERE id = v_invitation.id
  RETURNING *
  INTO v_accepted_invitation;

  IF v_invitation.scope_id IS NULL THEN
    INSERT INTO user_roles (
      profile_id,
      role,
      scope_type,
      scope_id,
      granted_by,
      granted_at,
      expires_at,
      status,
      is_active,
      created_at,
      updated_at
    )
    VALUES (
      v_profile.id,
      v_invitation.invited_role,
      v_invitation.scope_type,
      NULL,
      v_invitation.invited_by,
      v_now,
      NULL,
      'active',
      true,
      v_now,
      v_now
    )
    ON CONFLICT (profile_id, role, scope_type)
      WHERE status = 'active'
        AND is_active = true
        AND deleted_at IS NULL
        AND scope_id IS NULL
    DO UPDATE
      SET status = 'active',
          is_active = true,
          granted_by = EXCLUDED.granted_by,
          granted_at = v_now,
          expires_at = NULL,
          updated_at = v_now;
  ELSE
    INSERT INTO user_roles (
      profile_id,
      role,
      scope_type,
      scope_id,
      granted_by,
      granted_at,
      expires_at,
      status,
      is_active,
      created_at,
      updated_at
    )
    VALUES (
      v_profile.id,
      v_invitation.invited_role,
      v_invitation.scope_type,
      v_invitation.scope_id,
      v_invitation.invited_by,
      v_now,
      NULL,
      'active',
      true,
      v_now,
      v_now
    )
    ON CONFLICT (profile_id, role, scope_type, scope_id)
      WHERE status = 'active'
        AND is_active = true
        AND deleted_at IS NULL
        AND scope_id IS NOT NULL
    DO UPDATE
      SET status = 'active',
          is_active = true,
          granted_by = EXCLUDED.granted_by,
          granted_at = v_now,
          expires_at = NULL,
          updated_at = v_now;
  END IF;

  -- 국가·직분·세대: 예전 앱 UPDATE와 같게 넘어온 값 그대로 저장한다.
  -- 실패하면(예: 없는 국가 id) 위의 수락·역할 부여까지 모두 되돌려진다.
  UPDATE profiles
  SET country_id = p_country_id,
      ministry_position = v_ministry_position,
      generation_number = p_generation_number
  WHERE id = v_profile.id
    AND deleted_at IS NULL;

  INSERT INTO audit_logs (
    actor_id,
    action,
    table_name,
    record_id,
    old_values,
    new_values,
    reason,
    created_at
  )
  VALUES (
    v_profile.id,
    'invitation_accepted',
    'invitations',
    v_invitation.id,
    NULL,
    jsonb_build_object(
      'invitation_id', v_invitation.id,
      'profile_id', v_profile.id,
      'auth_user_id', p_auth_user_id,
      'email', v_email,
      'role', v_invitation.invited_role,
      'scope_type', v_invitation.scope_type,
      'scope_id', v_invitation.scope_id,
      'invited_by', v_invitation.invited_by
    ),
    NULL,
    v_now
  );

  RETURN jsonb_build_object(
    'invitation', to_jsonb(v_accepted_invitation),
    'profile_id', v_profile.id,
    'role', v_invitation.invited_role,
    'scope_type', v_invitation.scope_type,
    'scope_id', v_invitation.scope_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_invitation(text, uuid, text, text, text, uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_invitation(text, uuid, text, text, text, uuid, text, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text, uuid, text, text, text, uuid, text, integer) TO service_role;

COMMIT;
