"use client";

import { useState, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type {
  CoachingGenealogyData,
  GenealogyNode,
} from "@/lib/api/admin/coaching-genealogy";
import { useI18n } from "@/lib/i18n/useI18n";
import { GenealogyAssignPanel } from "./GenealogyAssignPanel";
import { GenealogyMapPrintReport } from "./GenealogyMapPrintReport";
import { GenealogyMapView } from "./GenealogyMapView";
import { GenealogyStatsPanel } from "./GenealogyStatsPanel";
import {
  GenealogySummaryBand,
  GenealogyTreeListView,
} from "./GenealogyTreeListView";
import { GenealogyTreeView } from "./GenealogyTreeView";
import {
  GenealogyTreePrintBody,
  GenealogyTreePrintHeader,
} from "./GenealogyTreePrintReport";
import { GenerationHistoryPanel } from "./GenerationHistoryPanel";

type GenealogyView = "tree" | "map" | "assign" | "history";

type CoachingGenealogyClientProps = {
  data: CoachingGenealogyData;
  view: GenealogyView;
};

const TABS: Array<{ fallback: string; key: string; value: GenealogyView }> = [
  { fallback: "계보 트리", key: "genealogy.tree", value: "tree" },
  { fallback: "지역 현황", key: "genealogy.map", value: "map" },
  { fallback: "배정 관리", key: "genealogy.assign", value: "assign" },
  { fallback: "변경 이력", key: "genealogy.history", value: "history" },
];

function getViewLabel(
  view: GenealogyView,
  t: (key: string, fallback?: string) => string,
) {
  const tab = TABS.find((item) => item.value === view);

  return tab ? t(tab.key, tab.fallback) : t("genealogy.tree", "계보 트리");
}

const VIEW_VALUES = TABS.map((tab) => tab.value);

function parseView(value: string | null): GenealogyView | null {
  return VIEW_VALUES.includes(value as GenealogyView)
    ? (value as GenealogyView)
    : null;
}

function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>) {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function buildHref(searchParams: URLSearchParams, view: GenealogyView) {
  const params = new URLSearchParams(searchParams.toString());
  params.set("view", view);
  return `/admin/coaching-genealogy?${params.toString()}`;
}

function getNodeLabel(node: GenealogyNode | null) {
  return node?.label ?? "선택된 회원이 없습니다.";
}

function getCountryOptions(data: CoachingGenealogyData) {
  return data.countryStats.filter((country) => country.countryId);
}

function getChurchOptions(data: CoachingGenealogyData) {
  return data.churchStats.filter((church) => church.churchId);
}

function getGenerationOptions(data: CoachingGenealogyData) {
  return data.generationStats.filter(
    (generation) => generation.generationNumber !== null,
  );
}

function getMapMarkerTypeFilter(
  value: string | null,
): "all" | "country" | "region" | "church" {
  return value === "country" || value === "region" || value === "church"
    ? value
    : "all";
}

function formatPrintTimestamp(date = new Date()) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");

  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function getFilterSummary(
  data: CoachingGenealogyData,
  t: (key: string, fallback?: string) => string,
) {
  const country =
    data.countryStats.find(
      (countryItem) => countryItem.countryId === data.filters.countryId,
    ) ?? null;
  const region =
    data.regionStats.find(
      (regionItem) => regionItem.regionId === data.filters.regionId,
    ) ?? null;
  const church =
    data.churchStats.find(
      (churchItem) => churchItem.churchId === data.filters.churchId,
    ) ?? null;
  const group =
    data.groupStats.find((groupItem) => groupItem.groupId === data.filters.groupId) ??
    null;
  const generation =
    data.generationStats.find(
      (generationItem) =>
        generationItem.generationNumber === data.filters.generationNumber,
    ) ?? null;

  return [
    `${t("genealogy.filterCountry", "국가")}: ${
      country
        ? country.countryCode
          ? `${country.countryName} (${country.countryCode})`
          : country.countryName
        : t("common.all", "전체")
    }`,
    `${t("genealogy.filterRegion", "지역")}: ${region?.regionName ?? t("common.all", "전체")}`,
    `${t("genealogy.filterChurch", "교회")}: ${church?.churchName ?? t("common.all", "전체")}${
      group ? ` · ${t("genealogy.filterGroup", "그룹")}: ${group.groupName}` : ""
    }`,
    `${t("genealogy.filterGeneration", "세대")}: ${generation?.label ?? t("common.all", "전체")}`,
  ].join(" / ");
}

function PrintReportHeader({
  filterSummary,
  printedAt,
  printedAtLabel,
  printedAtPlaceholder,
  title,
}: {
  filterSummary: string;
  printedAt: string;
  printedAtLabel: string;
  printedAtPlaceholder: string;
  title: string;
}) {
  return (
    <div className="genealogy-print-header">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
        GO Coaching Genealogy Report
      </p>
      <h1 className="mt-1 text-2xl font-semibold text-ink-strong">{title}</h1>
      <div className="mt-3 grid gap-1 text-sm text-ink-muted sm:grid-cols-2">
        <p>{printedAtLabel}: {printedAt || printedAtPlaceholder}</p>
        <p>{filterSummary}</p>
      </div>
    </div>
  );
}

function PlaceholderPanel({ view }: { view: GenealogyView }) {
  const { t } = useI18n();
  const label = getViewLabel(view, t);
  const message =
    view === "map"
      ? "지역 지도는 다음 단계에서 구현됩니다."
      : view === "assign"
        ? "배정 관리는 다음 단계에서 구현됩니다."
        : "세대 변경 이력은 다음 단계에서 구현됩니다.";

  return (
    <section className="rounded-md border border-line-base bg-surface-card p-8">
      <h2 className="text-xl font-semibold">{label}</h2>
      <p className="mt-3 text-ink-muted">{message}</p>
    </section>
  );
}

export function CoachingGenealogyClient({
  data,
  view: initialView,
}: CoachingGenealogyClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // 탭(view)과 선택 회원(selectedNodeId)은 서버 데이터에 영향을 주지 않는다.
  // 그래서 서버 왕복 없이 주소만 바꾸고(history.pushState), 화면은 이미 받은
  // data로 바로 그린다. Next는 pushState를 useSearchParams에 반영하므로
  // 뒤로/앞으로 가기도 그대로 동작한다.
  const view = parseView(searchParams.get("view")) ?? initialView;

  function pushClientParams(params: URLSearchParams) {
    window.history.pushState(null, "", `${pathname}?${params.toString()}`);
  }
  const { t } = useI18n();
  const [printedAt, setPrintedAt] = useState("");
  // 계보 트리 탭 보기 방식: 명단(기본) 또는 그림(피라미드)
  const [treeMode, setTreeMode] = useState<"list" | "chart">("list");
  const selectedNode =
    data.nodes.find((node) => node.id === searchParams.get("selectedNodeId")) ??
    null;
  const countryOptions = getCountryOptions(data);
  const churchOptions = getChurchOptions(data);
  const generationOptions = getGenerationOptions(data);
  const hasFilterOptions =
    countryOptions.length > 0 ||
    churchOptions.length > 0 ||
    generationOptions.length > 0;
  const printTarget = view === "tree" || view === "map" ? view : null;
  const filterSummary = getFilterSummary(data, t);
  const selectedCountryOption = countryOptions.find(
    (country) => country.countryId === data.filters.countryId,
  );
  const selectedChurchOption = churchOptions.find(
    (church) => church.churchId === data.filters.churchId,
  );
  const selectedGroupOption = data.groupStats.find(
    (group) => group.groupId === data.filters.groupId,
  );
  // 교회 메뉴 값: "church:<id>" 또는 "group:<id>"
  const churchMenuValue = data.filters.groupId
    ? `group:${data.filters.groupId}`
    : data.filters.churchId
      ? `church:${data.filters.churchId}`
      : "";
  const selectedGenerationOption = generationOptions.find(
    (generation) =>
      generation.generationNumber === data.filters.generationNumber,
  );
  const activeFilterChips = [
    selectedCountryOption
      ? {
          key: "countryId",
          label: selectedCountryOption.countryCode
            ? `${selectedCountryOption.countryName} (${selectedCountryOption.countryCode})`
            : selectedCountryOption.countryName,
        }
      : null,
    selectedChurchOption
      ? { key: "churchId", label: selectedChurchOption.churchName }
      : null,
    selectedGroupOption
      ? { key: "groupId", label: selectedGroupOption.groupName }
      : null,
    selectedGenerationOption
      ? { key: "generationNumber", label: selectedGenerationOption.label }
      : null,
  ].filter((chip): chip is { key: string; label: string } => chip !== null);

  function updateFilter(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());

    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }

    // 교회가 바뀌거나 지워지면 그 교회 안의 그룹 선택도 지운다.
    if (key === "churchId") {
      params.delete("groupId");
    }

    params.set("view", view);
    params.delete("selectedNodeId");
    router.push(`${pathname}?${params.toString()}`);
  }

  function updateChurchMenu(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    const [kind, id] = value.split(":");
    const group =
      kind === "group"
        ? data.groupStats.find((groupItem) => groupItem.groupId === id)
        : null;

    params.delete("churchId");
    params.delete("groupId");

    if (kind === "church" && id) {
      params.set("churchId", id);
    } else if (group) {
      if (group.churchId) {
        params.set("churchId", group.churchId);
      }
      params.set("groupId", group.groupId);
    }

    params.set("view", view);
    params.delete("selectedNodeId");
    router.push(`${pathname}?${params.toString()}`);
  }

  function resetFilters() {
    router.push(`${pathname}?view=${view}`);
  }

  function selectNode(nodeId: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", "tree");
    params.set("selectedNodeId", nodeId);
    pushClientParams(params);
  }

  function handlePrint(target: "tree" | "map") {
    if (typeof window === "undefined") {
      return;
    }

    setPrintedAt(formatPrintTimestamp());

    const className =
      target === "tree" ? "printing-genealogy-tree" : "printing-genealogy-map";
    let cleaned = false;

    const cleanup = () => {
      if (cleaned) {
        return;
      }

      cleaned = true;
      document.body.classList.remove(className);
      window.removeEventListener("afterprint", cleanup);
    };

    document.body.classList.add(className);
    window.addEventListener("afterprint", cleanup);
    window.requestAnimationFrame(() => {
      window.print();
      window.setTimeout(cleanup, 1000);
    });
  }

  return (
    <div className="mt-8 space-y-6">
      <style>{`
        .genealogy-print-header {
          display: none;
        }

        .print-only {
          display: none;
        }

        @media print {
          @page {
            size: A4 landscape;
            margin: 8mm;
          }

          body.printing-genealogy-tree,
          body.printing-genealogy-map {
            background: white !important;
          }

          body.printing-genealogy-tree .lg\\:pl-sidebar {
            padding-left: 0 !important;
          }

          body.printing-genealogy-tree main {
            min-height: 0 !important;
            max-width: none !important;
            width: 100% !important;
            padding: 0 !important;
            margin: 0 !important;
            background: white !important;
          }

          body.printing-genealogy-tree main > section {
            width: 100% !important;
            max-width: none !important;
            padding: 0 !important;
            margin: 0 !important;
          }

          body.printing-genealogy-tree main > section > div {
            margin-top: 0 !important;
            gap: 0 !important;
          }

          body.printing-genealogy-tree #genealogy-tree-print-area,
          body.printing-genealogy-map #genealogy-map-print-area {
            display: block !important;
            position: static !important;
            left: auto !important;
            top: auto !important;
            width: 100% !important;
            height: auto !important;
            max-width: none !important;
            background: white !important;
            color: black !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
            visibility: visible !important;
            print-color-adjust: exact;
            -webkit-print-color-adjust: exact;
          }

          body.printing-genealogy-tree #genealogy-tree-print-area *,
          body.printing-genealogy-map #genealogy-map-print-area * {
            visibility: visible !important;
          }

          body.printing-genealogy-tree main > section > div:first-child,
          body.printing-genealogy-map main > section > div:first-child,
          body.printing-genealogy-tree .no-print,
          body.printing-genealogy-map .no-print {
            display: none !important;
          }

          body.printing-genealogy-tree .genealogy-print-content,
          body.printing-genealogy-map #genealogy-map-print-area > .grid {
            display: grid !important;
            grid-template-columns: minmax(0, 1fr) 78mm !important;
            gap: 6mm !important;
            align-items: start !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
            position: static !important;
            left: auto !important;
            top: auto !important;
            height: auto !important;
            overflow: visible !important;
          }

          body.printing-genealogy-tree .genealogy-print-content {
            grid-template-columns: minmax(0, 78%) minmax(0, 22%) !important;
            gap: 4mm !important;
            margin: 0 !important;
            padding: 0 !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area > .grid {
            display: grid !important;
            grid-template-columns: minmax(0, 72%) minmax(0, 28%) !important;
            gap: 5mm !important;
            align-items: stretch !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
            margin-top: 0 !important;
            padding-top: 0 !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area .genealogy-map-print-layout {
            display: grid !important;
            grid-template-columns: minmax(0, 72%) minmax(0, 28%) !important;
            gap: 5mm !important;
            align-items: stretch !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
            margin-top: 0 !important;
            padding-top: 0 !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area > .grid > section,
          body.printing-genealogy-map #genealogy-map-print-area > .grid > aside {
            min-width: 0 !important;
            max-width: 100% !important;
            padding: 2mm !important;
            margin: 0 !important;
            position: static !important;
            inset: auto !important;
            z-index: auto !important;
            overflow: hidden !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area .map-screen-map-section {
            min-width: 0 !important;
            max-width: 100% !important;
            height: 115mm !important;
            max-height: 115mm !important;
            padding: 0 !important;
            margin: 0 !important;
            position: relative !important;
            inset: auto !important;
            z-index: auto !important;
            overflow: hidden !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area .map-screen-filter {
            display: none !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area > .grid > aside.map-screen-aside {
            display: grid !important;
            gap: 2mm !important;
            align-content: start !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area .map-screen-aside > div {
            border: 1px solid #e5e7eb !important;
            border-radius: 4px !important;
            background: white !important;
            margin: 0 !important;
            padding: 2mm !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            overflow: hidden !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area .map-screen-aside dl,
          body.printing-genealogy-map #genealogy-map-print-area .map-screen-aside .space-y-2 {
            display: grid !important;
            gap: 1mm !important;
            margin: 0 !important;
            padding: 0 !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area .map-screen-aside dl > div,
          body.printing-genealogy-map #genealogy-map-print-area .map-screen-aside .space-y-2 > div {
            display: flex !important;
            justify-content: space-between !important;
            gap: 2mm !important;
            border-bottom: 1px solid #f1f5f9 !important;
            padding-bottom: 0.7mm !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area .map-screen-aside .grid.grid-cols-2 {
            display: grid !important;
            grid-template-columns: repeat(2, 1fr) !important;
            gap: 1.5mm !important;
          }

          body.printing-genealogy-tree .genealogy-print-main {
            min-width: 0 !important;
            min-height: 0 !important;
            padding: 1.5mm !important;
            margin: 0 !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
            overflow: visible !important;
            position: static !important;
            left: auto !important;
            top: auto !important;
            height: auto !important;
          }

          body.printing-genealogy-tree .genealogy-print-main > div:first-child {
            display: none !important;
            margin: 0 !important;
            padding: 0 !important;
          }

          body.printing-genealogy-tree .genealogy-print-main > div:first-child h2 {
            font-size: 11pt !important;
            line-height: 1.15 !important;
            margin: 0 !important;
          }

          body.printing-genealogy-tree .genealogy-print-main > div:first-child p {
            display: none !important;
          }

          body.printing-genealogy-tree #genealogy-tree-print-area,
          body.printing-genealogy-map #genealogy-map-print-area {
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
          }

          body.printing-genealogy-tree #genealogy-tree-print-area .space-y-4 {
            display: block !important;
          }

          body.printing-genealogy-tree #genealogy-tree-print-area .overflow-x-auto {
            overflow: visible !important;
            max-height: none !important;
            max-width: 100% !important;
            border: 0 !important;
            background: white !important;
          }

          body.printing-genealogy-tree #genealogy-tree-print-area .genealogy-tree-svg-shell {
            display: block !important;
            overflow: visible !important;
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
          }

          body.printing-genealogy-tree #genealogy-tree-print-area svg,
          body.printing-genealogy-map #genealogy-map-print-area svg {
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            display: block !important;
            height: auto !important;
            max-height: 145mm !important;
          }

          body.printing-genealogy-tree #genealogy-tree-print-area svg {
            height: 122mm !important;
            max-height: 122mm !important;
          }

          body.printing-genealogy-map .leaflet-container {
            height: 113mm !important;
            max-height: 113mm !important;
            position: relative !important;
            top: auto !important;
            left: auto !important;
            right: auto !important;
            bottom: auto !important;
            margin-top: 0 !important;
            padding-top: 0 !important;
            overflow: hidden !important;
            z-index: auto !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
          }

          body.printing-genealogy-map .leaflet-pane,
          body.printing-genealogy-map .leaflet-map-pane,
          body.printing-genealogy-map .leaflet-tile-pane,
          body.printing-genealogy-map .leaflet-tile-container,
          body.printing-genealogy-map .leaflet-marker-pane,
          body.printing-genealogy-map .leaflet-overlay-pane {
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
            will-change: auto !important;
          }

          body.printing-genealogy-map .genealogy-map-print-panel,
          body.printing-genealogy-map .genealogy-map-panel {
            width: 100% !important;
            height: 115mm !important;
            max-height: 115mm !important;
            overflow: hidden !important;
            position: relative !important;
            left: auto !important;
            top: auto !important;
            right: auto !important;
            bottom: auto !important;
            inset: auto !important;
            z-index: auto !important;
            margin-top: 0 !important;
            padding-top: 0 !important;
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
            print-color-adjust: exact;
            -webkit-print-color-adjust: exact;
          }

          body.printing-genealogy-map .genealogy-map-panel {
            background: linear-gradient(160deg, #dbeafe 0%, #bfdbfe 35%, #a7f3d0 70%, #d1fae5 100%) !important;
          }

          body.printing-genealogy-map .genealogy-map-print-panel {
            display: block !important;
          }

          body.printing-genealogy-map .genealogy-map-legend {
            display: none !important;
          }

          body.printing-genealogy-map .leaflet-control-container,
          body.printing-genealogy-map .leaflet-popup-pane {
            display: none !important;
          }

          body.printing-genealogy-map .genealogy-map-coordinate-warning {
            display: none !important;
          }

          body.printing-genealogy-map .genealogy-print-header > p:first-child {
            display: none !important;
          }

          body.printing-genealogy-map .genealogy-print-header h1 {
            font-size: 14px !important;
            line-height: 1.2 !important;
            margin: 0 !important;
          }

          body.printing-genealogy-map .genealogy-print-header > div {
            display: flex !important;
            flex-wrap: wrap !important;
            gap: 1mm 5mm !important;
            margin-top: 1mm !important;
          }

          body.printing-genealogy-map .genealogy-print-header > div p {
            font-size: 8px !important;
            line-height: 1.2 !important;
            margin: 0 !important;
          }

          body.printing-genealogy-map .genealogy-print-header {
            margin: 0 0 2mm 0 !important;
            padding: 0 !important;
          }

          body.printing-genealogy-tree .genealogy-print-header,
          body.printing-genealogy-map .genealogy-print-header {
            display: block !important;
            margin: 0 0 1.5mm 0 !important;
            padding: 0 0 1mm 0 !important;
            border-bottom: 1px solid #d4d4d8 !important;
            break-after: avoid !important;
            page-break-after: avoid !important;
          }

          body.printing-genealogy-map .genealogy-print-header {
            padding: 0 !important;
          }

          body.printing-genealogy-tree .genealogy-print-header > p:first-child {
            display: none !important;
          }

          body.printing-genealogy-tree .genealogy-print-header h1 {
            font-size: 12pt !important;
            line-height: 1.15 !important;
            margin: 0 !important;
          }

          body.printing-genealogy-tree .genealogy-print-header > div {
            display: flex !important;
            flex-wrap: wrap !important;
            gap: 1mm 5mm !important;
            margin-top: 1mm !important;
          }

          body.printing-genealogy-tree .genealogy-print-header > div p {
            font-size: 7.5pt !important;
            line-height: 1.2 !important;
            margin: 0 !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area label,
          body.printing-genealogy-map #genealogy-map-print-area select,
          body.printing-genealogy-map #genealogy-map-print-area button,
          body.printing-genealogy-map #genealogy-map-print-area a {
            display: none !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area h2 {
            font-size: 9pt !important;
            line-height: 1.15 !important;
            margin: 0 0 2mm 0 !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area .mt-4,
          body.printing-genealogy-map #genealogy-map-print-area .mt-3,
          body.printing-genealogy-map #genealogy-map-print-area .space-y-2 {
            margin-top: 1.5mm !important;
          }

          body.printing-genealogy-map #genealogy-map-print-area p,
          body.printing-genealogy-map #genealogy-map-print-area dt,
          body.printing-genealogy-map #genealogy-map-print-area dd,
          body.printing-genealogy-map #genealogy-map-print-area span {
            font-size: 8px !important;
            line-height: 1.2 !important;
          }

          body.printing-genealogy-tree .genealogy-print-side {
            min-width: 0 !important;
            max-width: 100% !important;
            display: grid !important;
            gap: 1.5mm !important;
            align-content: start !important;
            font-size: 9px !important;
            line-height: 1.3 !important;
          }

          body.printing-genealogy-tree .genealogy-print-side .print-card {
            border: 1px solid #e5e7eb !important;
            border-radius: 4px !important;
            padding: 3mm !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            background: white !important;
          }

          body.printing-genealogy-tree .genealogy-print-side h2,
          body.printing-genealogy-tree .genealogy-print-side h3 {
            font-size: 10px !important;
            margin: 0 0 2mm 0 !important;
            line-height: 1.25 !important;
          }

          body.printing-genealogy-tree .genealogy-print-side p,
          body.printing-genealogy-tree .genealogy-print-side li,
          body.printing-genealogy-tree .genealogy-print-side span,
          body.printing-genealogy-tree .genealogy-print-side dt,
          body.printing-genealogy-tree .genealogy-print-side dd,
          body.printing-genealogy-tree .genealogy-print-side strong {
            font-size: 9px !important;
            line-height: 1.3 !important;
          }

          body.printing-genealogy-tree .print-compact-list {
            display: grid !important;
            gap: 0.7mm !important;
            margin: 0 !important;
            padding: 0 !important;
            list-style: none !important;
          }

          body.printing-genealogy-tree .print-compact-list div,
          body.printing-genealogy-tree .print-compact-list li {
            display: flex !important;
            justify-content: space-between !important;
            gap: 1.5mm !important;
            border-bottom: 1px solid #f1f5f9 !important;
            padding-bottom: 0.5mm !important;
          }

          body.printing-genealogy-tree .print-compact-list dt,
          body.printing-genealogy-tree .print-compact-list span {
            color: #64748b !important;
            font-weight: 500 !important;
          }

          body.printing-genealogy-tree .print-compact-list dd,
          body.printing-genealogy-tree .print-compact-list strong {
            color: #0f172a !important;
            font-weight: 600 !important;
            margin: 0 !important;
            text-align: right !important;
          }

          body.printing-genealogy-tree section,
          body.printing-genealogy-tree aside,
          body.printing-genealogy-map section,
          body.printing-genealogy-map aside {
            break-before: auto !important;
            page-break-before: auto !important;
            break-after: auto !important;
            page-break-after: auto !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
            box-shadow: none !important;
          }

          body.printing-genealogy-tree .genealogy-print-side .print-card {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>

      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <nav
          className="inline-flex flex-wrap gap-1 rounded-xl border border-line-base bg-surface-sunken p-1"
          aria-label={t("genealogy.title", "계보도 보기 탭")}
        >
          {TABS.map((tab) => {
            const isActive = view === tab.value;

            return (
              <a
                aria-current={isActive ? "page" : undefined}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-surface-card text-ink-strong shadow-sm"
                    : "text-ink-muted hover:text-ink-base"
                }`}
                href={buildHref(searchParams, tab.value)}
                key={tab.value}
                onClick={(event) => {
                  // 새 탭 열기 등은 브라우저에 맡기고, 일반 클릭만 서버 왕복 없이 전환한다.
                  if (!isPlainLeftClick(event)) {
                    return;
                  }
                  event.preventDefault();
                  if (isActive) {
                    return;
                  }
                  const params = new URLSearchParams(searchParams.toString());
                  params.set("view", tab.value);
                  pushClientParams(params);
                }}
              >
                {t(tab.key, tab.fallback)}
              </a>
            );
          })}
        </nav>

        {printTarget ? (
          <button
            className="rounded-md border border-line-base bg-surface-card px-4 py-2 text-sm font-medium text-ink-base hover:border-line-base"
            onClick={() => handlePrint(printTarget)}
            type="button"
          >
            {printTarget === "tree"
              ? t("genealogy.printTree", "계보 트리 인쇄")
              : t("genealogy.printMap", "지역 현황 인쇄")}
          </button>
        ) : null}
      </div>

      <section className="no-print rounded-card border border-line-base bg-surface-card p-5">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-48">
            <label
              className="block text-sm font-medium text-ink-muted"
              htmlFor="country-filter"
            >
              {t("genealogy.country", "국가")}
            </label>
            <select
              className="mt-2 w-full rounded-md border border-line-base bg-surface-card px-3 py-2 text-sm"
              id="country-filter"
              onChange={(event) => updateFilter("countryId", event.target.value)}
              value={data.filters.countryId ?? ""}
            >
              <option value="">{t("common.all", "전체")}</option>
              {countryOptions.map((country) => (
                <option key={country.countryId} value={country.countryId ?? ""}>
                  {country.countryCode
                    ? `${country.countryName} (${country.countryCode})`
                    : country.countryName}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-48">
            <label
              className="block text-sm font-medium text-ink-muted"
              htmlFor="church-filter"
            >
              {t("genealogy.church", "교회")}
            </label>
            <select
              className="mt-2 w-full rounded-md border border-line-base bg-surface-card px-3 py-2 text-sm"
              id="church-filter"
              onChange={(event) => updateChurchMenu(event.target.value)}
              value={churchMenuValue}
            >
              <option value="">{t("common.all", "전체")}</option>
              {churchOptions.flatMap((church) => [
                <option key={`church:${church.churchId}`} value={`church:${church.churchId}`}>
                  {church.churchName}
                </option>,
                ...data.groupStats
                  .filter((group) => group.churchId === church.churchId)
                  .map((group) => (
                    <option key={`group:${group.groupId}`} value={`group:${group.groupId}`}>
                      {`   └ ${group.groupName}`}
                    </option>
                  )),
              ])}
            </select>
          </div>

          <div className="min-w-40">
            <label
              className="block text-sm font-medium text-ink-muted"
              htmlFor="generation-filter"
            >
              {t("genealogy.generation", "세대")}
            </label>
            <select
              className="mt-2 w-full rounded-md border border-line-base bg-surface-card px-3 py-2 text-sm"
              id="generation-filter"
              onChange={(event) =>
                updateFilter("generationNumber", event.target.value)
              }
              value={data.filters.generationNumber?.toString() ?? ""}
            >
              <option value="">{t("common.all", "전체")}</option>
              {generationOptions.map((generation) => (
                <option
                  key={generation.generationNumber}
                  value={generation.generationNumber ?? ""}
                >
                  {generation.label}
                </option>
              ))}
            </select>
          </div>

          <button
            className="rounded-control border border-line-base px-4 py-2 text-sm font-medium text-ink-base"
            onClick={resetFilters}
            type="button"
          >
            {t("genealogy.resetFilters", "필터 초기화")}
          </button>
        </div>
        {activeFilterChips.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-ink-faint">
              {t("genealogy.activeFilters", "적용된 필터")}
            </span>
            {activeFilterChips.map((chip) => (
              <button
                aria-label={`${chip.label} ${t("genealogy.removeFilter", "필터 제거")}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700"
                key={chip.key}
                onClick={() => updateFilter(chip.key, "")}
                type="button"
              >
                {chip.label}
                <span aria-hidden>×</span>
              </button>
            ))}
          </div>
        ) : null}
        {!hasFilterOptions ? (
          <div className="mt-4 rounded-control border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p>
              {t(
                "genealogy.noFilterOptions",
                "현재 활성 코칭 관계에 연결된 회원 중 국가/교회/세대 정보가 있는 회원이 없습니다. 배정 관리 탭에서 국가/세대가 입력된 회원을 코치 관계에 연결하면 필터 옵션이 표시됩니다.",
              )}
            </p>
            <Link
              className="mt-3 inline-flex rounded-md border border-amber-300 bg-surface-card px-3 py-2 text-sm font-semibold text-amber-900"
              href="/admin/coaching-genealogy?view=assign"
            >
              {t("genealogy.goAssign", "배정 관리로 이동")}
            </Link>
          </div>
        ) : null}
      </section>

      {view === "tree" ? (
        data.nodes.length === 0 || data.edges.length === 0 ? (
          <div id="genealogy-tree-print-area">
            <GenealogyTreePrintHeader
              data={data}
              filterSummary={filterSummary}
              printedAt={printedAt}
            />
            <section className="rounded-md border border-line-base bg-surface-card p-8">
              <h2 className="text-xl font-semibold">
                {t("genealogy.tree", "계보 트리")}
              </h2>
              <p className="mt-3 text-ink-muted">
                {t("genealogy.noRelationships", "표시할 코칭 관계가 없습니다. 아직 활성 코칭 관계가 없습니다.")}
              </p>
            </section>
          </div>
        ) : (
          <div id="genealogy-tree-print-area">
            <GenealogyTreePrintHeader
              data={data}
              filterSummary={filterSummary}
              printedAt={printedAt}
            />
            {/* 화면용(인쇄에서는 GenealogyTreePrintBody가 대신 나온다) */}
            <div className="genealogy-print-content space-y-4">
              <GenealogySummaryBand data={data} />
              <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                <section className="genealogy-print-main min-w-0 rounded-card border border-line-base bg-surface-card p-4">
                  {/* 설명 글 길이와 상관없이 명단/그림 버튼은 항상 오른쪽 위 같은 자리에 둔다. */}
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-xl font-semibold">
                        {t("genealogy.tree", "계보 트리")}
                      </h2>
                      <p className="mt-1 text-sm text-ink-muted">
                        {treeMode === "list"
                          ? "코치 아래에 코치이가 들여 써집니다. 이름을 누르면 오른쪽에 상세 정보가 나옵니다."
                          : t("genealogy.nodeClickHelp", "노드를 클릭하면 오른쪽 패널에서 상세 정보를 확인할 수 있습니다.")}
                        {" "}
                        {t("genealogy.currentSelection", "현재 선택")}: {getNodeLabel(selectedNode)}
                      </p>
                    </div>
                    <div
                      aria-label="계보 보기 방식"
                      className="flex flex-none overflow-hidden rounded-md border border-line-base text-sm"
                      role="group"
                    >
                      {(
                        [
                          { value: "list", label: "명단" },
                          { value: "chart", label: "그림" },
                        ] as const
                      ).map((option) => (
                        <button
                          aria-pressed={treeMode === option.value}
                          className={`px-3 py-1.5 ${
                            treeMode === option.value
                              ? "bg-surface-sunken font-semibold text-ink-strong"
                              : "bg-surface-card text-ink-muted hover:bg-surface-app"
                          }`}
                          key={option.value}
                          onClick={() => setTreeMode(option.value)}
                          type="button"
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {treeMode === "list" ? (
                    <GenealogyTreeListView
                      data={data}
                      key={filterSummary}
                      onSelectNode={selectNode}
                      selectedNodeId={selectedNode?.id ?? null}
                    />
                  ) : (
                    <GenealogyTreeView
                      diagnostics={data.diagnostics}
                      edges={data.edges}
                      filterCountryId={data.filters.countryId}
                      filterGenerationNumber={data.filters.generationNumber}
                      nodes={data.nodes}
                      onSelectNode={selectNode}
                      relationshipStatus={data.filters.status}
                      selectedNodeId={selectedNode?.id ?? null}
                    />
                  )}
                </section>

                <div className="no-print">
                  <GenealogyStatsPanel
                    data={data}
                    onSelectNode={selectNode}
                    selectedNode={selectedNode}
                  />
                </div>
              </div>
            </div>
            <GenealogyTreePrintBody data={data} selectedNode={selectedNode} />
          </div>
        )
      ) : view === "map" ? (
        <>
          <div id="genealogy-map-print-area">
            <PrintReportHeader
              filterSummary={filterSummary}
              printedAt={printedAt}
              printedAtLabel={t("genealogy.printedAt", "출력일")}
              printedAtPlaceholder={t("genealogy.generatedOnPrint", "인쇄 시 생성")}
              title={t("genealogy.regionalMap", "지역별 코칭 분포 지도")}
            />
            <GenealogyMapView data={data} />
          </div>
          <GenealogyMapPrintReport
            data={data}
            filterSummary={filterSummary}
            markerType={getMapMarkerTypeFilter(searchParams.get("markerType"))}
            printedAt={printedAt}
          />
        </>
      ) : view === "assign" ? (
        <GenealogyAssignPanel data={data} />
      ) : view === "history" ? (
        <GenerationHistoryPanel data={data} />
      ) : (
        <PlaceholderPanel view={view} />
      )}
    </div>
  );
}
