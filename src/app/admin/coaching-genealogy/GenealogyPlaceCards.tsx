"use client";

import type { MapMarker } from "@/lib/api/admin/coaching-genealogy";

type GenealogyPlaceCardsProps = {
  markers: MapMarker[];
  selectedMarkerId: string | null;
  selectedMarkerType: string | null;
  onSelectMarker: (marker: MapMarker) => void;
  getMarkerTypeLabel: (markerType: MapMarker["markerType"]) => string;
  formatGenerationBreakdown: (items: MapMarker["generationBreakdown"]) => string;
};

const MARKER_TYPE_ORDER: MapMarker["markerType"][] = ["country", "region", "church"];

const GEN_COLORS: Record<number, string> = {
  1: "#534AB7",
  2: "#0F6E56",
  3: "#BA7517",
  4: "#993C1D",
};

const MISSING_GEN_COLOR = "#94a3b8";

function getGenerationColor(generationNumber: number | null) {
  return generationNumber === null
    ? MISSING_GEN_COLOR
    : GEN_COLORS[generationNumber] ?? MISSING_GEN_COLOR;
}

function GenerationBar({ marker }: { marker: MapMarker }) {
  const total = marker.generationBreakdown.reduce(
    (sum, item) => sum + item.profileCount,
    0,
  );

  return (
    <div
      aria-hidden="true"
      className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-surface-app"
    >
      {total > 0
        ? marker.generationBreakdown.map((item) => (
            <span
              key={item.generationNumber ?? "missing"}
              style={{
                width: `${(item.profileCount / total) * 100}%`,
                backgroundColor: getGenerationColor(item.generationNumber),
              }}
            />
          ))
        : null}
    </div>
  );
}

// 위치 정보가 없으므로 지도 대신 국가·지역·교회별 카드 목록으로 보여 준다.
export function GenealogyPlaceCards({
  markers,
  selectedMarkerId,
  selectedMarkerType,
  onSelectMarker,
  getMarkerTypeLabel,
  formatGenerationBreakdown,
}: GenealogyPlaceCardsProps) {
  const sections = MARKER_TYPE_ORDER.map((markerType) => ({
    markerType,
    items: markers
      .filter((marker) => marker.markerType === markerType)
      .sort(
        (a, b) =>
          b.profileCount - a.profileCount || a.name.localeCompare(b.name, "ko"),
      ),
  })).filter((section) => section.items.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
        <span>막대 = 세대 비율</span>
        {[1, 2, 3, 4].map((generation) => (
          <span className="inline-flex items-center gap-1" key={generation}>
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: GEN_COLORS[generation] }}
            />
            G{generation}
          </span>
        ))}
      </div>

      {sections.length === 0 ? (
        <div className="rounded-md border border-line-base bg-surface-app p-8 text-sm text-ink-muted">
          선택한 기준에 해당하는 항목이 없습니다.
        </div>
      ) : (
        sections.map((section) => (
          <section key={section.markerType}>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h3 className="text-sm font-semibold text-ink-base">
                {getMarkerTypeLabel(section.markerType)} {section.items.length}곳
              </h3>
              <span className="text-xs text-ink-faint">사람 수 많은 순</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
              {section.items.map((marker) => {
                const isSelected =
                  marker.id === selectedMarkerId &&
                  marker.markerType === selectedMarkerType;

                return (
                  <button
                    aria-label={`${getMarkerTypeLabel(marker.markerType)} ${marker.name} ${marker.profileCount}명 상세 보기`}
                    aria-pressed={isSelected}
                    className={`rounded-md border bg-surface-card p-3 text-left transition-colors hover:border-navy-900/40 ${
                      isSelected
                        ? "border-navy-900 ring-1 ring-navy-900"
                        : "border-line-base"
                    }`}
                    key={`${marker.markerType}-${marker.id ?? marker.name}`}
                    onClick={() => onSelectMarker(marker)}
                    type="button"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-semibold text-ink-base">
                        {marker.name}
                      </span>
                      <span className="shrink-0 text-sm font-semibold text-ink-base">
                        {marker.profileCount}명
                      </span>
                    </div>
                    <GenerationBar marker={marker} />
                    <p className="mt-2 truncate text-xs text-ink-muted">
                      {formatGenerationBreakdown(marker.generationBreakdown)}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
