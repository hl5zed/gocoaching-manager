-- 회원 한 명에게 지우지 않은 활성(active) 목실기 기획안이 두 개 생기지 않도록 막는다.
--
-- 배경:
--   최초 목실기 저장(saveMyMoksilgiPlan)은 기획안 ID가 비어 있으면 바로 INSERT한다.
--   0022에는 profile_id 일반 인덱스만 있어, 두 기기에서 동시에 처음 저장하거나
--   응답이 늦어 다시 저장하면 활성 기획안이 두 개 생길 수 있었다.
--   조회(getOwnedPlan)는 가장 최근 수정된 한 건만 읽으므로 다른 기획안의 목표·실적이 사라진 것처럼 보였다.
--
-- 처리:
--   1) 이미 겹친 데이터가 있으면 자동으로 고치지 않고 대상 목록과 함께 중단한다.
--      (2026-12-16 운영 확인: 겹침 없음)
--   2) 지우지 않은 active 기획안에만 적용되는 profile_id 부분 고유 인덱스를 만든다.
--      draft·archived·삭제된 기획안은 제한하지 않는다.
--
-- 바꾸지 않는 것: 기획안 상태 값, 버전 필드, RLS 정책, 표 구조, 다른 목실기 표.

DO $$
DECLARE
  v_duplicates text;
BEGIN
  SELECT string_agg(
           format('profile=%s plans=%s', d.profile_id, d.ids),
           E'\n'
         )
    INTO v_duplicates
  FROM (
    SELECT
      mp.profile_id,
      string_agg(mp.id::text, ', ' ORDER BY mp.updated_at DESC) AS ids
    FROM public.moksilgi_plans mp
    WHERE mp.deleted_at IS NULL
      AND mp.status = 'active'
    GROUP BY mp.profile_id
    HAVING count(*) > 1
  ) d;

  IF v_duplicates IS NOT NULL THEN
    RAISE EXCEPTION
      '활성 목실기 기획안이 두 개 이상인 회원이 있습니다. 먼저 한 건만 남기고 정리해 주세요.%', E'\n' || v_duplicates;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_moksilgi_plans_active_profile
  ON public.moksilgi_plans (profile_id)
  WHERE deleted_at IS NULL
    AND status = 'active';
