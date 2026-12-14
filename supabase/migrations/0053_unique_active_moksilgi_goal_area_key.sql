-- 한 목실기(plan) 안에서 보이는 목표 영역이 같은 칸(area_key)에 두 개 생기지 않도록 막는다.
--
-- 배경:
--   목표 영역은 목실기 화면을 열 때 빠진 기본 칸을 자동으로 만든다(ensureDefaultAreas).
--   화면이 동시에 두 번 열리거나, 숨긴 영역을 읽지 못하던 문제(0052로 해결) 때문에
--   같은 plan에 같은 area_key의 보이는 영역이 두 개 이상 생길 수 있었다.
--   (plan_id, area_key)에는 중복을 막는 제약이 없었다.
--
-- 처리 순서:
--   1) 이미 있는 중복을 정리한다. 같은 (plan_id, area_key)의 보이는 영역 중 하나만 남긴다.
--      남길 영역: 살아 있는 세부 목표가 가장 많은 것 → 먼저 만든 것 → id 순.
--   2) 나머지 영역에 달린 세부 목표와 월간 기록의 area_id를 남길 영역으로 옮긴다(기록 보존).
--   3) 나머지 영역은 지우지 않고 숨김 처리(deleted_at)만 한다.
--   4) 숨기지 않은 영역에만 적용되는 부분 유니크 인덱스를 만든다.
--      숨긴 영역(deleted_at 있음)은 같은 칸에 여러 개 있어도 된다.
--
-- 1)~3)은 임시 테이블 없이 한 SQL 문장(데이터 변경 CTE)으로 처리한다.
-- Supabase SQL Editor는 문장마다 다른 연결에서 실행될 수 있어 임시 테이블을 다음 문장에서 못 볼 수 있기 때문이다.
-- 한 문장이므로 세 테이블 변경이 함께 반영되거나 함께 취소된다.
--
-- 바꾸지 않는 것: area_key 값, 성취율 계산 기준, 세부 목표·월간 기록 내용, RLS 정책.

WITH live_areas AS (
  SELECT
    a.id,
    a.plan_id,
    a.area_key,
    a.created_at,
    (
      SELECT count(*)
      FROM public.moksilgi_detail_goals g
      WHERE g.area_id = a.id
        AND g.deleted_at IS NULL
    ) AS live_goal_count
  FROM public.moksilgi_goal_areas a
  WHERE a.deleted_at IS NULL
),
ranked AS (
  SELECT
    id,
    row_number() OVER keeper_order AS keep_rank,
    first_value(id) OVER keeper_order AS keeper_id
  FROM live_areas
  WINDOW keeper_order AS (
    PARTITION BY plan_id, area_key
    ORDER BY live_goal_count DESC, created_at ASC, id ASC
  )
),
duplicates AS (
  SELECT id AS duplicate_id, keeper_id
  FROM ranked
  WHERE keep_rank > 1
),
-- 세부 목표(숨긴 것 포함)를 남길 영역으로 옮긴다.
moved_detail_goals AS (
  UPDATE public.moksilgi_detail_goals g
  SET area_id = d.keeper_id,
      updated_at = now()
  FROM duplicates d
  WHERE g.area_id = d.duplicate_id
  RETURNING g.id
),
-- 월간 기록(숨긴 것 포함)도 같은 영역으로 옮긴다.
-- 월간 기록 유니크 기준(detail_goal_id, year, month)은 바뀌지 않는다.
moved_monthly_records AS (
  UPDATE public.moksilgi_monthly_records r
  SET area_id = d.keeper_id,
      updated_at = now()
  FROM duplicates d
  WHERE r.area_id = d.duplicate_id
  RETURNING r.id
)
-- 중복 영역은 지우지 않고 숨김 처리만 한다.
UPDATE public.moksilgi_goal_areas a
SET deleted_at = now(),
    updated_at = now()
FROM duplicates d
WHERE a.id = d.duplicate_id;

CREATE UNIQUE INDEX IF NOT EXISTS moksilgi_goal_areas_plan_area_key_active_unique
  ON public.moksilgi_goal_areas (plan_id, area_key)
  WHERE deleted_at IS NULL;
