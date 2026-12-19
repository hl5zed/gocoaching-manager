"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type {
  CoachingGenealogyData,
  GenealogyNode,
  MapMarker,
} from "@/lib/api/admin/coaching-genealogy";
import {
  GenealogyPlaceTable,
  GenerationMixBar,
  PLACE_TYPES,
  PLACE_TYPE_LABELS,
  countNamedPlaces,
  generationMixText,
  type PlaceType,
} from "./GenealogyPlaceTable";
import { GenealogySummaryBand } from "./GenealogyTreeListView";

// 지역 현황 탭: 요약 띠 + 국가·지역·교회 전환 표 + 선택 항목 패널.
// 인쇄는 GenealogyMapPrintReport가 따로 맡는다(이 화면은 인쇄에서 숨김).
// 표 종류는 주소의 placeType에 둔다. markerType은 인쇄 보고서가 읽으므로 건드리지 않아
// 화면에서 어느 표를 보든 인쇄에는 국가·지역·교회가 모두 나온다.

type GenealogyMapViewProps = {
  data: CoachingGenealogyData;
};

function parsePlaceType(value: string | null): PlaceType {
  return value === "region" || value === "church" ? value : "country";
}

function buildTreeHref(searchParams: URLSearchParams, marker: MapMarker | null) {
  const params = new URLSearchParams(searchParams.toString());
  params.set("view", "tree");
  params.delete("selectedMarkerId");
  params.delete("selectedMarkerType");
  params.delete("placeType");

  if (marker?.id && marker.markerType === "country") {
    params.set("countryId", marker.id);
  }

  if (marker?.id && marker.markerType === "region") {
    params.set("regionId", marker.id);
  }

  // 지역 현황 교회는 본인 소속 교회 기준이라 같은 기준의 필터로 넘긴다.
  if (marker?.id && marker.markerType === "church") {
    params.set("profileChurchId", marker.id);
  }

  return `/admin/coaching-genealogy?${params.toString()}`;
}

/** 국가·교회는 회원 정보로 이름 목록을 만든다. 지역은 회원 정보에 지역 값이 없어 만들 수 없다. */
function membersOf(marker: MapMarker, nodes: GenealogyNode[]): GenealogyNode[] | null {
  if (marker.markerType === "country") {
    return nodes.filter((node) => node.countryId === marker.id);
  }

  if (marker.markerType === "church") {
    return nodes.filter((node) => node.profileChurchId === marker.id);
  }

  return null;
}

function SelectedPlacePanel({
  marker,
  nodes,
  searchParams,
}: {
  marker: MapMarker | null;
  nodes: GenealogyNode[];
  searchParams: URLSearchParams;
}) {
  if (!marker) {
    return (
      <section className="rounded-card border border-line-base bg-surface-card p-4">
        <p className="text-xs font-medium text-ink-faint">선택 항목</p>
        <p className="mt-2 rounded-md bg-surface-app p-3 text-sm text-ink-muted">
          표에서 줄을 누르면 인원, 세대 구성, 회원 이름이 여기에 표시됩니다.
        </p>
      </section>
    );
  }

  const members = membersOf(marker, nodes);
  const sortedMembers = members
    ? [...members].sort(
        (a, b) =>
          (a.generationNumber ?? 99) - (b.generationNumber ?? 99) ||
          a.label.localeCompare(b.label, "ko"),
      )
    : null;

  return (
    <section className="rounded-card border border-line-base bg-surface-card p-4">
      <p className="text-xs font-medium text-ink-faint">
        선택한 {PLACE_TYPE_LABELS[marker.markerType]}
      </p>
      <p className="mt-1 break-words text-lg font-semibold text-ink-strong">
        {marker.name}
        {marker.code ? (
          <span className="ml-1.5 rounded bg-surface-app px-1.5 align-middle text-xs font-normal text-ink-muted">
            {marker.code}
          </span>
        ) : null}
      </p>
      <div className="mt-2">
        <GenerationMixBar height="h-2" marker={marker} />
        <p className="mt-1 text-xs text-ink-muted">{generationMixText(marker)}</p>
      </div>

      <dl className="mt-3 text-sm">
        {[
          { label: "인원", value: `${marker.profileCount}명` },
          { label: "코치", value: `${marker.coachCount}명` },
          { label: "코치이", value: `${marker.coacheeCount}명` },
          { label: "활성 관계", value: `${marker.relationshipCount}건` },
          ...(marker.markerType === "region" && marker.churchCount !== undefined
            ? [{ label: "교회", value: `${marker.churchCount}곳` }]
            : []),
        ].map((row) => (
          <div className="flex justify-between gap-3 border-b border-line-soft py-1.5 last:border-b-0" key={row.label}>
            <dt className="text-ink-faint">{row.label}</dt>
            <dd className="font-medium text-ink-strong">{row.value}</dd>
          </div>
        ))}
      </dl>

      {sortedMembers ? (
        <div className="mt-3">
          <p className="text-xs font-medium text-ink-faint">회원 {sortedMembers.length}명</p>
          {sortedMembers.length > 0 ? (
            <ul className="mt-1 flex flex-wrap gap-1">
              {sortedMembers.map((node) => (
                <li
                  className="rounded bg-surface-app px-1.5 py-0.5 text-xs text-ink-base"
                  key={node.id}
                >
                  {node.label}
                  <span className="ml-1 text-ink-faint">
                    {node.generationNumber ? `G${node.generationNumber}` : "G?"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-ink-muted">계보에 표시된 회원이 없습니다.</p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-xs text-ink-muted">
          지역별 회원 이름은 계보 트리에서 확인할 수 있습니다.
        </p>
      )}

      {marker.id ? (
        <Link
          className="mt-3 block rounded-md border border-line-base px-3 py-2 text-center text-sm font-medium text-ink-base hover:bg-surface-app"
          href={buildTreeHref(searchParams, marker)}
        >
          계보 트리에서 보기
        </Link>
      ) : null}
    </section>
  );
}

export function GenealogyMapView({ data }: GenealogyMapViewProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const placeType = parsePlaceType(searchParams.get("placeType"));
  const selectedMarkerId = searchParams.get("selectedMarkerId");
  const selectedMarkerType = searchParams.get("selectedMarkerType");
  const placeMarkers = data.mapMarkers.filter((marker) => marker.markerType === placeType);
  const selectedMarker =
    data.mapMarkers.find(
      (marker) =>
        selectedMarkerId !== null &&
        (marker.id ?? "") === selectedMarkerId &&
        marker.markerType === selectedMarkerType,
    ) ?? null;
  // 비중은 인쇄 보고서와 같이 이 표 인원 합계 기준(표 안의 %를 더하면 100%).
  const totalProfiles = placeMarkers.reduce((sum, marker) => sum + marker.profileCount, 0);
  const unassignedCountry = data.mapMarkers
    .filter((marker) => marker.markerType === "country" && !marker.id)
    .reduce((sum, marker) => sum + marker.profileCount, 0);
  const unassignedChurch = data.mapMarkers
    .filter((marker) => marker.markerType === "church" && !marker.id)
    .reduce((sum, marker) => sum + marker.profileCount, 0);

  // 표 종류·선택은 서버 데이터와 무관하므로 서버 왕복 없이 주소만 바꾼다.
  function pushParams(update: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", "map");
    update(params);
    window.history.pushState(null, "", `${pathname}?${params.toString()}`);
  }

  function selectPlaceType(next: PlaceType) {
    pushParams((params) => {
      params.set("placeType", next);
      params.delete("selectedMarkerId");
      params.delete("selectedMarkerType");
    });
  }

  function selectMarker(marker: MapMarker) {
    pushParams((params) => {
      params.set("selectedMarkerId", marker.id ?? "");
      params.set("selectedMarkerType", marker.markerType);
    });
  }

  return (
    <div className="space-y-4">
      <GenealogySummaryBand data={data} />

      <div className="genealogy-map-print-layout grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="map-screen-map-section min-w-0 rounded-card border border-line-base bg-surface-card p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold">지역 현황</h2>
              <p className="mt-1 text-sm text-ink-muted">
                국가·지역·교회별 인원과 세대 구성입니다. 줄을 누르면 오른쪽에 상세 정보가 나옵니다.
              </p>
            </div>
            <div
              aria-label="표 종류"
              className="flex flex-none overflow-hidden rounded-md border border-line-base text-sm"
              role="group"
            >
              {PLACE_TYPES.map((type) => (
                <button
                  aria-pressed={placeType === type}
                  className={`px-3 py-1.5 ${
                    placeType === type
                      ? "bg-surface-sunken font-semibold text-ink-strong"
                      : "bg-surface-card text-ink-muted hover:bg-surface-app"
                  }`}
                  key={type}
                  onClick={() => selectPlaceType(type)}
                  type="button"
                >
                  {PLACE_TYPE_LABELS[type]} {countNamedPlaces(data.mapMarkers, type)}
                </button>
              ))}
            </div>
          </div>

          {data.mapMarkers.length === 0 ? (
            <div className="rounded-md border border-line-base bg-surface-app p-8 text-sm text-ink-muted">
              표시할 국가·지역·교회 데이터가 없습니다.
            </div>
          ) : (
            <GenealogyPlaceTable
              key={placeType}
              markers={placeMarkers}
              onSelectMarker={selectMarker}
              placeType={placeType}
              selectedMarkerId={selectedMarkerId}
              selectedMarkerType={selectedMarkerType}
              totalProfiles={totalProfiles}
            />
          )}
        </section>

        <aside className="map-screen-aside space-y-4 xl:sticky xl:top-4">
          <SelectedPlacePanel
            marker={selectedMarker}
            nodes={data.nodes}
            searchParams={searchParams}
          />

          {unassignedCountry > 0 || unassignedChurch > 0 ? (
            <section className="rounded-card border border-amber-200 bg-amber-50 p-4 text-amber-900">
              <p className="text-sm font-semibold">확인 필요</p>
              <ul className="mt-1 space-y-0.5 text-sm">
                {unassignedCountry > 0 ? <li>국가 미지정 {unassignedCountry}명</li> : null}
                {unassignedChurch > 0 ? <li>소속 교회 미지정 {unassignedChurch}명</li> : null}
              </ul>
              <p className="mt-2 text-xs text-amber-800">
                각 표 맨 아래의 &quot;미지정&quot; 줄을 누르면 해당 회원을 볼 수 있습니다.
              </p>
            </section>
          ) : null}

          <p className="px-1 text-xs text-ink-faint">
            교회 = 회원 본인 소속 교회 기준 · 인쇄하면 국가·지역·교회 표가 모두 나옵니다.
          </p>
        </aside>
      </div>
    </div>
  );
}
