"use client";

import { useState } from "react";
import type { MapMarker } from "@/lib/api/admin/coaching-genealogy";
import { formatPercent, getGenerationColor } from "./GenealogyMapPrintReport";

// 지역 현황 화면의 국가·지역·교회 표. 칸 구성은 지역 현황 인쇄 보고서와 같다.

export type PlaceType = MapMarker["markerType"];

export const PLACE_TYPE_LABELS: Record<PlaceType, string> = {
  country: "국가",
  region: "지역",
  church: "교회",
};

export const PLACE_TYPES: PlaceType[] = ["country", "region", "church"];

/** 미지정(id 없음)을 뺀 곳 수 */
export function countNamedPlaces(markers: MapMarker[], placeType: PlaceType) {
  return markers.filter((marker) => marker.markerType === placeType && marker.id).length;
}

/** 사람 수 많은 순, 미지정은 맨 아래 */
export function sortPlaces(markers: MapMarker[]) {
  return [...markers].sort(
    (a, b) =>
      Number(a.id === null) - Number(b.id === null) ||
      b.profileCount - a.profileCount ||
      a.name.localeCompare(b.name, "ko"),
  );
}

export function GenerationMixBar({
  marker,
  height = "h-1.5",
}: {
  marker: MapMarker;
  height?: string;
}) {
  const total = marker.generationBreakdown.reduce((sum, item) => sum + item.profileCount, 0);

  return (
    <span aria-hidden="true" className={`flex ${height} overflow-hidden rounded-full bg-surface-sunken`}>
      {total > 0
        ? marker.generationBreakdown
            .filter((item) => item.profileCount > 0)
            .map((item) => (
              <span
                key={item.generationNumber ?? "missing"}
                style={{
                  width: `${(item.profileCount / total) * 100}%`,
                  backgroundColor: getGenerationColor(item.generationNumber),
                }}
              />
            ))
        : null}
    </span>
  );
}

export function generationMixText(marker: MapMarker) {
  const visible = marker.generationBreakdown.filter((item) => item.profileCount > 0);

  return visible.length > 0
    ? visible
        .map((item) =>
          `${item.generationNumber === null ? "미지정" : `G${item.generationNumber}`} ${item.profileCount}`,
        )
        .join(" · ")
    : "세대 정보 없음";
}

export function GenealogyPlaceTable({
  markers,
  onSelectMarker,
  placeType,
  selectedMarkerId,
  selectedMarkerType,
  totalProfiles,
}: {
  /** 이 표에 보일 한 종류(placeType)의 항목 */
  markers: MapMarker[];
  onSelectMarker: (marker: MapMarker) => void;
  placeType: PlaceType;
  selectedMarkerId: string | null;
  selectedMarkerType: string | null;
  /** 비중 계산 기준(이 표의 인원 합계) */
  totalProfiles: number;
}) {
  const [query, setQuery] = useState("");
  const keyword = query.trim().toLowerCase();
  const rows = sortPlaces(markers).filter(
    (marker) => !keyword || marker.name.toLowerCase().includes(keyword),
  );
  const maxCount = Math.max(1, ...markers.map((marker) => marker.profileCount));
  const columns =
    "grid grid-cols-[minmax(0,1fr)_3.5rem] gap-2 sm:grid-cols-[minmax(0,1.8fr)_3.5rem_minmax(0,1fr)_3rem_3.5rem_minmax(0,1.2fr)]";

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input
          aria-label={`${PLACE_TYPE_LABELS[placeType]} 이름 검색`}
          className="h-9 w-48 rounded-md border border-line-base bg-surface-card px-3 text-sm"
          onChange={(event) => setQuery(event.target.value)}
          placeholder={`${PLACE_TYPE_LABELS[placeType]} 이름 검색`}
          type="search"
          value={query}
        />
        <span className="ml-auto text-xs text-ink-faint">
          {placeType === "church" ? "회원 본인 소속 교회 기준 · " : ""}사람 수 많은 순 · 미지정은 맨 아래
        </span>
      </div>

      <div aria-label={`${PLACE_TYPE_LABELS[placeType]}별 현황`} className="overflow-hidden rounded-md border border-line-base" role="table">
        <div className={`${columns} border-b border-line-base bg-surface-app px-3 py-2 text-xs font-medium text-ink-muted`} role="row">
          <span role="columnheader">이름</span>
          <span className="text-right" role="columnheader">인원</span>
          <span className="hidden sm:block" role="columnheader">비중</span>
          <span className="hidden text-right sm:block" role="columnheader">코치</span>
          <span className="hidden text-right sm:block" role="columnheader">코치이</span>
          <span className="hidden sm:block" role="columnheader">세대 구성</span>
        </div>

        {rows.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-ink-muted">
            {keyword ? "검색한 이름이 없습니다." : "선택한 조건에 해당하는 항목이 없습니다."}
          </p>
        ) : null}

        {rows.map((marker) => {
          // 미지정 줄은 id가 없어 주소에 빈 값("")으로 남는다.
          const isSelected =
            selectedMarkerId !== null &&
            (marker.id ?? "") === selectedMarkerId &&
            marker.markerType === selectedMarkerType;
          const isUnassigned = marker.id === null;
          return (
            <button
              aria-pressed={isSelected}
              className={`${columns} w-full items-center border-b border-line-soft px-3 py-2 text-left text-sm last:border-b-0 ${
                isSelected ? "bg-sky-50" : "hover:bg-surface-app"
              } ${isUnassigned ? "text-ink-muted" : "text-ink-strong"}`}
              key={`${marker.markerType}-${marker.id ?? "missing"}`}
              onClick={() => onSelectMarker(marker)}
              role="row"
              type="button"
            >
              <span className="min-w-0" role="cell">
                <span className={`break-words ${isUnassigned ? "" : "font-medium"}`}>{marker.name}</span>
                {marker.code ? (
                  <span className="ml-1.5 rounded bg-surface-app px-1 text-[11px] text-ink-faint">{marker.code}</span>
                ) : null}
                {placeType === "region" && marker.churchCount !== undefined ? (
                  <span className="block text-xs text-ink-faint">교회 {marker.churchCount}곳</span>
                ) : null}
              </span>
              <span className="text-right font-semibold tabular-nums" role="cell">
                {marker.profileCount}명
              </span>
              <span className="hidden items-center gap-2 sm:flex" role="cell">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                  <span
                    className="block h-full rounded-full bg-ink-faint"
                    style={{ width: `${(marker.profileCount / maxCount) * 100}%` }}
                  />
                </span>
                <span className="w-9 text-right text-xs text-ink-faint tabular-nums">
                  {formatPercent(marker.profileCount, totalProfiles)}
                </span>
              </span>
              <span className="hidden text-right tabular-nums sm:block" role="cell">{marker.coachCount}</span>
              <span className="hidden text-right tabular-nums sm:block" role="cell">{marker.coacheeCount}</span>
              <span className="hidden min-w-0 sm:block" role="cell">
                <GenerationMixBar marker={marker} />
                <span className="mt-0.5 block truncate text-[11px] text-ink-faint">{generationMixText(marker)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
