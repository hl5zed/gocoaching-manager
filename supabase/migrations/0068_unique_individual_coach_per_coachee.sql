-- 개인 코칭(individual_coaching)에서 코치이 한 명에게 진행 중인 담당 코치가 두 명 생기지 않도록 막는다.
--
-- 배경:
--   코칭 계보 배정(assignCoachingGenealogy)은 "다른 담당 코치가 있으면 건너뜀"을 앱에서 조회 후 INSERT로 처리한다.
--   조회와 INSERT 사이에 잠금이 없고, 0018의 고유 인덱스 두 개는 coach_profile_id를 포함해
--   서로 다른 코치와의 관계를 중복으로 보지 않는다.
--   그래서 두 관리자가 같은 코치이를 서로 다른 코치에게 동시에 배정하면 둘 다 성공할 수 있었다.
--
-- 처리:
--   1) 이미 겹친 데이터가 있으면 자동으로 고치지 않고 대상 목록과 함께 중단한다.
--      (2026-12-16 운영 확인: 진행 중 개인 코칭 6건, 겹침 없음)
--   2) 진행 중(active·paused)이고 지우지 않은 개인 코칭 관계에만 적용되는
--      코치이 기준 부분 고유 인덱스를 만든다.
--      종료·보관·삭제된 관계, 개인 코칭이 아닌 유형(그룹 코칭 등)은 제한하지 않는다.
--
-- 바꾸지 않는 것: 0018 인덱스, 관계 상태 값, relationship_type 값, RLS 정책, 표 구조.

DO $$
DECLARE
  v_duplicates text;
BEGIN
  SELECT string_agg(
           format('coachee=%s relationships=%s', d.coachee_profile_id, d.ids),
           E'\n'
         )
    INTO v_duplicates
  FROM (
    SELECT
      cr.coachee_profile_id,
      string_agg(cr.id::text || '(' || cr.status || ')', ', ' ORDER BY cr.created_at) AS ids
    FROM public.coaching_relationships cr
    WHERE cr.deleted_at IS NULL
      AND cr.status IN ('active', 'paused')
      AND cr.relationship_type = 'individual_coaching'
    GROUP BY cr.coachee_profile_id
    HAVING count(*) > 1
  ) d;

  IF v_duplicates IS NOT NULL THEN
    RAISE EXCEPTION
      '진행 중인 개인 코칭 담당 코치가 두 명 이상인 코치이가 있습니다. 먼저 한 관계만 남기고 정리해 주세요.%', E'\n' || v_duplicates;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_coaching_relationships_individual_coachee
  ON public.coaching_relationships (coachee_profile_id)
  WHERE deleted_at IS NULL
    AND status IN ('active', 'paused')
    AND relationship_type = 'individual_coaching';
