-- =============================================================================
-- Migration: 0072_backfill_moksilgi_current_snapshot.sql
-- Project:   GOThriveCoaching
-- Purpose:   활성 목실기 기획안 중 현재 버전의 스냅샷(moksilgi_plan_versions)이 없는 것을
--            현재 내용으로 채우고, (plan_id, version_number) 고유 인덱스를 추가한다.
--
-- 배경:
--   회원 수정 저장의 스냅샷 생성은 실패해도 로그만 남기고, 0041의 v1 승인본 생성도
--   일부 기획안에서 빠져 있었다. 운영 점검(2026-12-16): 활성 기획안 8건 중 2건이
--   현재 버전 스냅샷 없음(둘 다 v1·approved, 스냅샷 0건), 제출 상태 누락 0건,
--   같은 버전 번호 중복 0건.
--   또 0041 파일에는 (plan_id, version_number) 고유 인덱스가 있지만 운영 DB에는 없었다.
--
-- 바뀌는 것:
--   1) 같은 (plan_id, version_number) 스냅샷이 두 개 이상이면 목록과 함께 중단한다(지우지 않음).
--   2) 활성·삭제 안 된 기획안 중 현재 version_number 스냅샷이 없으면 현재 내용으로 만든다.
--      형태는 0041·0066·0071과 같다(plan 전체·숨기지 않은 영역·세부 목표).
--      기획안이 approved면 0041·0066과 같이 승인본(is_approved)으로 표시한다.
--   3) 고유 인덱스 uq_moksilgi_plan_versions_plan_version 추가.
--      0065·0066·0071 함수는 기획안 행 잠금 뒤, 회원 수정 저장은 버전 번호를 올린 뒤
--      스냅샷을 넣으므로 정상 흐름에서 이 인덱스에 걸리지 않는다.
--
-- 한계: 지난 버전(현재 이전 번호)의 빠진 스냅샷은 당시 내용이 없어 되살리지 않는다.
-- 그대로인 것: 기존 스냅샷 내용·승인 정보, 기획안 행, 표 구조, RLS, 앱 코드.
-- 다시 실행해도 안전하다(없는 스냅샷만 만들고, 인덱스는 IF NOT EXISTS).
-- 롤백: DROP INDEX IF EXISTS public.uq_moksilgi_plan_versions_plan_version;
--       복구 스냅샷은 change_reason = '버전 기록 누락 복구' 로 찾을 수 있다.
-- =============================================================================

DO $$
DECLARE
  v_duplicates text;
BEGIN
  SELECT string_agg(format('plan=%s version=%s count=%s', d.plan_id, d.version_number, d.cnt), E'\n')
    INTO v_duplicates
  FROM (
    SELECT plan_id, version_number, count(*) AS cnt
    FROM public.moksilgi_plan_versions
    GROUP BY plan_id, version_number
    HAVING count(*) > 1
  ) d;

  IF v_duplicates IS NOT NULL THEN
    RAISE EXCEPTION
      '같은 버전 번호의 목실기 스냅샷이 두 개 이상 있습니다. 먼저 정리해 주세요.%', E'\n' || v_duplicates;
  END IF;
END $$;

INSERT INTO public.moksilgi_plan_versions (
  plan_id,
  version_number,
  version_type,
  snapshot_json,
  change_reason,
  created_by,
  is_approved,
  approved_at,
  approved_by,
  created_at
)
SELECT
  p.id,
  p.version_number,
  p.version_type,
  jsonb_build_object(
    'plan',
    to_jsonb(p),
    'goal_areas',
    COALESCE((
      SELECT jsonb_agg(to_jsonb(a) ORDER BY a.sort_order)
      FROM public.moksilgi_goal_areas a
      WHERE a.plan_id = p.id
        AND a.deleted_at IS NULL
    ), '[]'::jsonb),
    'detail_goals',
    COALESCE((
      SELECT jsonb_agg(to_jsonb(g) ORDER BY g.sort_order)
      FROM public.moksilgi_detail_goals g
      WHERE g.plan_id = p.id
        AND g.deleted_at IS NULL
    ), '[]'::jsonb)
  ),
  '버전 기록 누락 복구',
  p.profile_id,
  p.version_type = 'approved',
  CASE WHEN p.version_type = 'approved' THEN COALESCE(p.approved_at, p.updated_at) END,
  CASE WHEN p.version_type = 'approved' THEN p.approved_by_profile_id END,
  now()
FROM public.moksilgi_plans p
WHERE p.status = 'active'
  AND p.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.moksilgi_plan_versions v
    WHERE v.plan_id = p.id
      AND v.version_number = p.version_number
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_moksilgi_plan_versions_plan_version
  ON public.moksilgi_plan_versions (plan_id, version_number);

-- 적용 후 확인:
--   SELECT count(*) FROM public.moksilgi_plan_versions WHERE change_reason = '버전 기록 누락 복구';  -- 2
--   SELECT indexname FROM pg_indexes WHERE indexname = 'uq_moksilgi_plan_versions_plan_version';
-- =============================================================================
