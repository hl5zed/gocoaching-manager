"use client";

import { useMemo, useState } from "react";
import { getRoleLabel } from "@/lib/ui/labels";
import type { CoachingGenealogyData } from "@/lib/api/admin/coaching-genealogy";
import { formatPercent, getGenerationColor } from "./GenealogyMapPrintReport";
import {
  buildTreeRows,
  getGenealogyKpis,
  type TreeRow,
} from "./GenealogyTreePrintReport";

// 계보 트리 탭의 기본 화면: 요약 띠 + 계보 명단.
// 명단 순서는 인쇄 보고서(buildTreeRows)와 같아서, 화면에서 본 그대로 인쇄된다.

function generationBadge(generationNumber: number | null) {
  return generationNumber === null ? "G?" : `G${generationNumber}`;
}

export function GenealogySummaryBand({ data }: { data: CoachingGenealogyData }) {
  const kpis = getGenealogyKpis(data);
  const generationTotal = data.generationStats.reduce(
    (sum, generation) => sum + generation.profileCount,
    0,
  );

  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 xl:grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,2.2fr)]">
      {kpis.map((kpi) => (
        <div className="rounded-md bg-surface-card px-3 py-2 ring-1 ring-line-base" key={kpi.label}>
          <p className="text-xs text-ink-faint">{kpi.label}</p>
          <p className="mt-0.5 text-lg font-semibold text-ink-strong">
            {kpi.value}
            <span className="ml-0.5 text-xs font-normal text-ink-muted">{kpi.unit}</span>
          </p>
        </div>
      ))}
      <div className="col-span-3 rounded-md bg-surface-card px-3 py-2 ring-1 ring-line-base sm:col-span-6 xl:col-span-1">
        <p className="flex justify-between text-xs text-ink-faint">
          <span>세대별 분포</span>
          <span>총 {generationTotal}명</span>
        </p>
        <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-surface-sunken">
          {generationTotal > 0
            ? data.generationStats
                .filter((generation) => generation.profileCount > 0)
                .map((generation) => (
                  <span
                    key={generation.generationNumber ?? "missing"}
                    style={{
                      width: `${(generation.profileCount / generationTotal) * 100}%`,
                      backgroundColor: getGenerationColor(generation.generationNumber),
                    }}
                  />
                ))
            : null}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-muted">
          {data.generationStats.map((generation) => (
            <span className="inline-flex items-center gap-1" key={generation.generationNumber ?? "missing"}>
              <i
                aria-hidden="true"
                className="inline-block h-2 w-2 rounded-sm"
                style={{ backgroundColor: getGenerationColor(generation.generationNumber) }}
              />
              {generation.generationNumber === null ? "미지정" : `G${generation.generationNumber}`}{" "}
              {generation.profileCount}명
              <span className="text-ink-faint">
                {formatPercent(generation.profileCount, generationTotal)}
              </span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

type VisibleRow = TreeRow & { index: number; hasChildren: boolean };

function getVisibleRows(rows: TreeRow[], collapsed: Set<number>, query: string): VisibleRow[] {
  const withChildren = rows.map((row, index) => ({
    ...row,
    index,
    hasChildren: !row.repeated && (rows[index + 1]?.depth ?? -1) > row.depth,
  }));
  const keyword = query.trim().toLowerCase();

  if (keyword) {
    // 검색: 이름이 맞는 회원과 그 위 코치 줄을 함께 보여 준다(접기 무시).
    const keep = new Set<number>();
    const path: number[] = [];
    withChildren.forEach((row, index) => {
      path.length = row.depth;
      path.push(index);
      if (row.node.label.toLowerCase().includes(keyword)) {
        path.forEach((pathIndex) => keep.add(pathIndex));
      }
    });
    return withChildren.filter((row) => keep.has(row.index));
  }

  const visible: VisibleRow[] = [];
  let hiddenBelowDepth: number | null = null;
  for (const row of withChildren) {
    if (hiddenBelowDepth !== null) {
      if (row.depth > hiddenBelowDepth) {
        continue;
      }
      hiddenBelowDepth = null;
    }
    visible.push(row);
    if (row.hasChildren && collapsed.has(row.index)) {
      hiddenBelowDepth = row.depth;
    }
  }
  return visible;
}

export function GenealogyTreeListView({
  data,
  onSelectNode,
  selectedNodeId,
}: {
  data: CoachingGenealogyData;
  onSelectNode: (nodeId: string) => void;
  selectedNodeId: string | null;
}) {
  const rows = useMemo(() => buildTreeRows(data), [data]);
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set());
  const [query, setQuery] = useState("");
  const visibleRows = getVisibleRows(rows, collapsed, query);
  const collapsibleIndexes = rows
    .map((row, index) => (!row.repeated && (rows[index + 1]?.depth ?? -1) > row.depth ? index : -1))
    .filter((index) => index >= 0);

  function toggle(index: number) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }

  const gridColumns =
    "grid grid-cols-[minmax(0,1fr)_4rem] gap-2 md:grid-cols-[minmax(0,2.2fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.6fr)_minmax(0,1.4fr)_4rem]";

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          aria-label="이름 검색"
          className="h-9 w-48 rounded-md border border-line-base bg-surface-card px-3 text-sm"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="이름 검색"
          type="search"
          value={query}
        />
        <span className="text-xs text-ink-faint">
          {query.trim()
            ? `검색 결과 ${visibleRows.filter((row) => row.node.label.toLowerCase().includes(query.trim().toLowerCase())).length}명`
            : `전체 ${data.nodes.length}명`}
        </span>
        {collapsibleIndexes.length > 0 && !query.trim() ? (
          <span className="ml-auto flex gap-1">
            <button
              className="rounded-md border border-line-base px-2.5 py-1 text-xs text-ink-muted hover:bg-surface-app"
              onClick={() => setCollapsed(new Set())}
              type="button"
            >
              모두 펼치기
            </button>
            <button
              className="rounded-md border border-line-base px-2.5 py-1 text-xs text-ink-muted hover:bg-surface-app"
              onClick={() =>
                setCollapsed(
                  new Set(collapsibleIndexes.filter((index) => rows[index]?.depth === 0)),
                )
              }
              type="button"
            >
              맨 위 코치만 보기
            </button>
          </span>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-md border border-line-base" role="table" aria-label="계보 명단">
        <div
          className={`${gridColumns} border-b border-line-base bg-surface-app px-3 py-2 text-xs font-medium text-ink-muted`}
          role="row"
        >
          <span role="columnheader">회원 (계보)</span>
          <span className="hidden md:block" role="columnheader">역할</span>
          <span className="hidden md:block" role="columnheader">국가</span>
          <span className="hidden md:block" role="columnheader">계보 소속 · 그룹</span>
          <span className="hidden md:block" role="columnheader">소속 교회</span>
          <span className="text-right" role="columnheader">코치이</span>
        </div>

        {visibleRows.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-ink-muted">
            검색한 이름의 회원이 없습니다.
          </p>
        ) : null}

        {visibleRows.map((row) => {
          const { node } = row;
          const isSelected = node.id === selectedNodeId;
          const isCollapsed = collapsed.has(row.index) && !query.trim();
          return (
            <div
              className={`${gridColumns} items-start border-b border-line-soft px-3 py-2 text-sm last:border-b-0 ${
                isSelected ? "bg-sky-50" : "hover:bg-surface-app"
              } ${row.depth === 0 && row.index > 0 ? "border-t border-t-line-base" : ""}`}
              key={row.key}
              role="row"
            >
              <div className="flex min-w-0 items-start gap-1.5" role="cell" style={{ paddingLeft: `${row.depth * 1.25}rem` }}>
                {row.hasChildren ? (
                  <button
                    aria-expanded={!isCollapsed}
                    aria-label={`${node.label} 아래 회원 ${isCollapsed ? "펼치기" : "접기"}`}
                    className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded text-xs text-ink-muted hover:bg-surface-sunken"
                    onClick={() => toggle(row.index)}
                    type="button"
                  >
                    {isCollapsed ? "▸" : "▾"}
                  </button>
                ) : (
                  <span aria-hidden="true" className="mt-0.5 w-5 flex-none text-center text-ink-faint">
                    {row.depth > 0 ? (row.isLastSibling ? "└" : "├") : ""}
                  </span>
                )}
                <button
                  aria-current={isSelected ? "true" : undefined}
                  className="flex min-w-0 items-start gap-1.5 text-left"
                  onClick={() => onSelectNode(node.id)}
                  type="button"
                >
                  <span
                    className="mt-0.5 flex-none rounded px-1.5 text-[11px] font-semibold leading-5 text-white"
                    style={{ backgroundColor: getGenerationColor(node.generationNumber) }}
                  >
                    {generationBadge(node.generationNumber)}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={`break-words ${
                        row.depth === 0 ? "font-semibold text-ink-strong" : "text-ink-strong"
                      } ${isSelected ? "underline decoration-sky-400 underline-offset-2" : ""}`}
                    >
                      {node.label}
                    </span>
                    {row.repeated ? (
                      <span className="block text-xs text-ink-faint">위에 이미 표시된 회원</span>
                    ) : null}
                    {row.coachNames.length > 1 ? (
                      <span className="block text-xs text-ink-faint">
                        코치: {row.coachNames.join(", ")}
                      </span>
                    ) : null}
                    {isCollapsed ? (
                      <span className="block text-xs text-ink-faint">하위 회원 접힘</span>
                    ) : null}
                  </span>
                </button>
              </div>
              <div className="hidden md:block" role="cell">
                {node.primaryRole ? getRoleLabel(node.primaryRole) : <span className="text-ink-faint">미지정</span>}
                {node.ministryPosition ? (
                  <span className="block text-xs text-ink-faint">{node.ministryPosition}</span>
                ) : null}
              </div>
              <div className="hidden md:block" role="cell">
                {node.countryName ? (
                  node.countryCode ?? node.countryName
                ) : (
                  <span className="text-ink-faint">미지정</span>
                )}
              </div>
              <div className="hidden min-w-0 break-words md:block" role="cell">
                {node.churchName ?? <span className="text-ink-faint">미지정</span>}
                {node.groupName ? (
                  <span className="block text-xs text-ink-faint">{node.groupName}</span>
                ) : null}
              </div>
              <div className="hidden min-w-0 break-words md:block" role="cell">
                {node.profileChurchName ?? <span className="text-ink-faint">미지정</span>}
              </div>
              <div className="text-right tabular-nums" role="cell">
                {node.activeCoacheeCount > 0 ? (
                  `${node.activeCoacheeCount}명`
                ) : (
                  <span className="text-ink-faint">0명</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
