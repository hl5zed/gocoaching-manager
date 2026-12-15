"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { GenealogyPlaceCards } from "./GenealogyPlaceCards";
import type {
  CoachingGenealogyData,
  GenerationBreakdownItem,
  MapMarker,
} from "@/lib/api/admin/coaching-genealogy";

type GenealogyMapViewProps = {
  data: CoachingGenealogyData;
};

type MarkerTypeFilter = "all" | "country" | "region" | "church";

function getMarkerTypeLabel(markerType: MapMarker["markerType"]) {
  if (markerType === "country") {
    return "국가";
  }

  if (markerType === "region") {
    return "지역";
  }

  return "교회";
}

function formatGenerationBreakdown(items: GenerationBreakdownItem[]) {
  return items.length > 0
    ? items.map((item) => `${item.label} ${item.profileCount}명`).join(" / ")
    : "세대 정보 없음";
}

function buildTreeHref(searchParams: URLSearchParams, marker: MapMarker | null) {
  const params = new URLSearchParams(searchParams.toString());
  params.set("view", "tree");
  params.delete("selectedMarkerId");
  params.delete("selectedMarkerType");

  if (marker?.id && marker.markerType === "country") {
    params.set("countryId", marker.id);
  }

  if (marker?.id && marker.markerType === "region") {
    params.set("regionId", marker.id);
  }

  // 지역 현황 교회 카드는 본인 소속 교회 기준이라 같은 기준의 필터로 넘긴다.
  if (marker?.id && marker.markerType === "church") {
    params.set("profileChurchId", marker.id);
  }

  return `/admin/coaching-genealogy?${params.toString()}`;
}

function MarkerDetail({
  marker,
  searchParams,
}: {
  marker: MapMarker | null;
  searchParams: URLSearchParams;
}) {
  if (!marker) {
    return (
      <div className="rounded-card border border-line-base bg-surface-card p-5">
        <h2 className="text-lg font-semibold">선택 항목</h2>
        <p className="mt-3 text-sm text-ink-muted">
          국가·지역·교회 카드를 선택하면 상세 통계가 표시됩니다.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-card border border-line-base bg-surface-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-ink-faint">
            {getMarkerTypeLabel(marker.markerType)}
          </p>
          <h2 className="mt-1 text-lg font-semibold">{marker.name}</h2>
        </div>
        <span className="rounded-full border border-line-base bg-surface-app px-2.5 py-1 text-xs font-medium text-ink-muted">
          {marker.code ?? "코드 없음"}
        </span>
      </div>

      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-ink-faint">전체 프로필 수</dt>
          <dd className="font-medium">{marker.profileCount}명</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-faint">코치 수</dt>
          <dd className="font-medium">{marker.coachCount}명</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-faint">코치이 수</dt>
          <dd className="font-medium">{marker.coacheeCount}명</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-ink-faint">활성 관계 수</dt>
          <dd className="font-medium">{marker.relationshipCount}개</dd>
        </div>
      </dl>

      <p className="mt-4 rounded-md bg-surface-app p-3 text-sm text-ink-muted">
        {formatGenerationBreakdown(marker.generationBreakdown)}
      </p>

      <Link
        className="mt-4 inline-flex rounded-control bg-navy-900 px-4 py-2 text-sm font-medium text-white"
        href={buildTreeHref(searchParams, marker)}
      >
        트리로 보기
      </Link>
    </div>
  );
}

export function GenealogyMapView({ data }: GenealogyMapViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const markerType = (searchParams.get("markerType") ??
    "all") as MarkerTypeFilter;
  const selectedMarkerId = searchParams.get("selectedMarkerId");
  const selectedMarkerType = searchParams.get("selectedMarkerType");
  const markerTypeFilteredMarkers = useMemo(
    () =>
      data.mapMarkers.filter(
        (marker) => markerType === "all" || marker.markerType === markerType,
      ),
    [data.mapMarkers, markerType],
  );
  const selectedMarker =
    data.mapMarkers.find(
      (marker) =>
        marker.id === selectedMarkerId &&
        marker.markerType === selectedMarkerType,
    ) ?? null;

  function updateMapFilter(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());

    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }

    params.set("view", "map");
    params.delete("selectedMarkerId");
    params.delete("selectedMarkerType");
    router.push(`${pathname}?${params.toString()}`);
  }

  function selectMarker(marker: MapMarker) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", "map");
    params.set("selectedMarkerId", marker.id ?? "");
    params.set("selectedMarkerType", marker.markerType);
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <div className="genealogy-map-print-layout grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <section className="map-screen-map-section rounded-card border border-line-base bg-surface-card p-5">
        <div className="map-screen-filter mb-5 flex flex-wrap items-end gap-4">
          <div className="min-w-44">
            <label
              className="block text-sm font-medium text-ink-muted"
              htmlFor="marker-type-filter"
            >
              마커 표시 기준
            </label>
            <select
              className="mt-2 w-full rounded-md border border-line-base bg-surface-card px-3 py-2 text-sm"
              id="marker-type-filter"
              onChange={(event) =>
                updateMapFilter("markerType", event.target.value)
              }
              value={markerType}
            >
              <option value="all">전체</option>
              <option value="country">국가</option>
              <option value="region">지역</option>
              <option value="church">교회</option>
            </select>
          </div>
        </div>

        {data.mapMarkers.length === 0 ? (
          <div className="rounded-md border border-line-base bg-surface-app p-8 text-ink-muted">
            표시할 국가·지역·교회 데이터가 없습니다.
          </div>
        ) : (
          <GenealogyPlaceCards
            formatGenerationBreakdown={formatGenerationBreakdown}
            getMarkerTypeLabel={getMarkerTypeLabel}
            markers={markerTypeFilteredMarkers}
            summaryMarkers={data.mapMarkers}
            onSelectMarker={selectMarker}
            selectedMarkerId={selectedMarkerId}
            selectedMarkerType={selectedMarkerType}
          />
        )}
      </section>

      <aside className="map-screen-aside space-y-5">
        <MarkerDetail marker={selectedMarker} searchParams={searchParams} />

        <section className="rounded-card border border-line-base bg-surface-card p-5">
          <h2 className="text-lg font-semibold">전체 현황</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md border border-line-base bg-surface-app p-3">
              <p className="text-ink-faint">전체 코치</p>
              <p className="mt-1 text-xl font-semibold">
                {data.summaryStats.totalCoaches}
              </p>
            </div>
            <div className="rounded-md border border-line-base bg-surface-app p-3">
              <p className="text-ink-faint">전체 코치이</p>
              <p className="mt-1 text-xl font-semibold">
                {data.summaryStats.totalCoachees}
              </p>
            </div>
            <div className="rounded-md border border-line-base bg-surface-app p-3">
              <p className="text-ink-faint">활성 관계</p>
              <p className="mt-1 text-xl font-semibold">
                {data.summaryStats.totalActiveRelationships}
              </p>
            </div>
            <div className="rounded-md border border-line-base bg-surface-app p-3">
              <p className="text-ink-faint">활동 국가</p>
              <p className="mt-1 text-xl font-semibold">
                {data.summaryStats.totalCountries}
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-card border border-line-base bg-surface-card p-5">
          <h2 className="text-lg font-semibold">세대별 분포</h2>
          <div className="mt-3 space-y-2 text-sm text-ink-base">
            {data.generationStats.length > 0 ? (
              data.generationStats.map((generation) => (
                <div
                  className="flex justify-between gap-3"
                  key={generation.generationNumber ?? "missing"}
                >
                  <span>{generation.label}</span>
                  <span className="font-medium">{generation.profileCount}명</span>
                </div>
              ))
            ) : (
              <p className="text-ink-muted">세대 통계가 없습니다.</p>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}
