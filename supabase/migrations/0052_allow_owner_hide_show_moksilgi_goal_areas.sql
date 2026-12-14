  -- 목실기 목표 영역 "사용 안 함(숨기기)"·"다시 보이기"가 RLS 때문에 막히는 문제를 해결한다.
  --
  -- 배경:
  --   목표 영역 숨기기는 기존 deleted_at 칸을 채우는 방식이다(DB 구조·집계 규칙 변경 없음).
  --   그러나 0024의 moksilgi_goal_areas 정책은 SELECT·UPDATE 모두 deleted_at IS NULL 행만 허용한다.
  --
  -- 증상:
  --   1) 숨기기: UPDATE로 deleted_at을 채운 새 행이 SELECT 정책(deleted_at IS NULL)을
  --      통과하지 못해 42501 "new row violates row-level security policy"로 거부된다.
  --      (세부 목표에서 같은 문제를 0049로 해결한 것과 동일한 원인)
  --   2) 다시 보이기: 숨긴 행은 SELECT·UPDATE USING에서 걸러져 읽을 수도, 되돌릴 수도 없다.
  --   3) 숨긴 행이 보이지 않으니 기본 영역 자동 생성이 "빠진 칸"으로 보고 같은 영역을 다시 만든다.
  --
  -- 해결:
  --   - 내 plan의 영역이면 deleted_at과 관계없이 읽을 수 있는 permissive SELECT 정책을 추가한다.
  --     (permissive 정책은 OR로 결합된다. 기존 정책은 그대로 둔다.)
  --   - UPDATE 정책의 USING에서 deleted_at IS NULL 조건을 빼서 숨긴 영역도 되돌릴 수 있게 한다.
  --   애플리케이션의 모든 영역 조회는 .is("deleted_at", null)로 숨긴 영역을 걸러내며,
  --   숨긴 영역까지 읽는 곳은 숨기기/다시 보이기/양식 적용/기본 영역 생성 판단뿐이다.
  --   소유권 경계(내 plan이 아닌 데이터는 읽기·수정 불가)는 그대로 유지된다.
  --   코치·코치메이커·관리자용 정책은 건드리지 않는다.
  
  DROP POLICY IF EXISTS "coachee can read own moksilgi goal areas incl deleted" ON public.moksilgi_goal_areas;
  CREATE POLICY "coachee can read own moksilgi goal areas incl deleted"
  ON public.moksilgi_goal_areas
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.moksilgi_plans p
      WHERE p.id = public.moksilgi_goal_areas.plan_id
        AND p.profile_id = public.current_profile_id()
        AND p.deleted_at IS NULL
    )
  );
  
  DROP POLICY IF EXISTS "coachee can update own moksilgi goal areas" ON public.moksilgi_goal_areas;
  CREATE POLICY "coachee can update own moksilgi goal areas"
  ON public.moksilgi_goal_areas
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.moksilgi_plans p
      WHERE p.id = public.moksilgi_goal_areas.plan_id
        AND p.profile_id = public.current_profile_id()
        AND p.deleted_at IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.moksilgi_plans p
      WHERE p.id = public.moksilgi_goal_areas.plan_id
        AND p.profile_id = public.current_profile_id()
        AND p.deleted_at IS NULL
    )
  );
