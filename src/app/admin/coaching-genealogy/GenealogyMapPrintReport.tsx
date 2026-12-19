"use client";

import type {
  CoachingGenealogyData,
  GenerationBreakdownItem,
  MapMarker,
} from "@/lib/api/admin/coaching-genealogy";

// 지역 현황 인쇄 전용 보고서. 화면에서는 숨기고, 인쇄할 때만 화면 레이아웃 대신 보인다.

type MarkerTypeFilter = "all" | "country" | "region" | "church";

type GenealogyMapPrintReportProps = {
  data: CoachingGenealogyData;
  filterSummary: string;
  markerType: MarkerTypeFilter;
  printedAt: string;
};

const GEN_COLORS: Record<number, string> = {
  1: "#534AB7",
  2: "#0F6E56",
  3: "#BA7517",
  4: "#993C1D",
};

const MISSING_GEN_COLOR = "#94a3b8";

const SECTION_META: Record<
  MapMarker["markerType"],
  { title: string; note: string }
> = {
  country: { title: "국가별 현황", note: "사람 수 많은 순" },
  region: { title: "지역별 현황", note: "사람 수 많은 순" },
  church: {
    title: "교회별 현황",
    note: "회원 본인 소속 교회 기준 · 사람 수 많은 순",
  },
};

const SECTION_ORDER: MapMarker["markerType"][] = ["country", "region", "church"];

export function getGenerationColor(generationNumber: number | null) {
  return generationNumber === null
    ? MISSING_GEN_COLOR
    : GEN_COLORS[generationNumber] ?? MISSING_GEN_COLOR;
}

function shortGenerationLabel(item: { generationNumber: number | null; label: string }) {
  return item.generationNumber === null ? "미지정" : `G${item.generationNumber}`;
}

export function formatPercent(value: number, total: number) {
  if (total <= 0) {
    return "0%";
  }

  const percent = (value / total) * 100;
  return percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
}

export function StackedBar({
  items,
  height,
}: {
  items: Array<{ generationNumber: number | null; profileCount: number }>;
  height: string;
}) {
  const total = items.reduce((sum, item) => sum + item.profileCount, 0);

  return (
    <div className="gmr-bar" style={{ height }}>
      {total > 0
        ? items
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
    </div>
  );
}

function BreakdownText({ items }: { items: GenerationBreakdownItem[] }) {
  const visible = items.filter((item) => item.profileCount > 0);

  if (visible.length === 0) {
    return <span className="gmr-muted">세대 정보 없음</span>;
  }

  return (
    <span className="gmr-breakdown">
      {visible.map((item) => (
        <span key={item.generationNumber ?? "missing"}>
          <i style={{ backgroundColor: getGenerationColor(item.generationNumber) }} />
          {shortGenerationLabel(item)} {item.profileCount}
        </span>
      ))}
    </span>
  );
}

function PlaceTable({
  markerType,
  items,
  totalProfiles,
}: {
  markerType: MapMarker["markerType"];
  items: MapMarker[];
  totalProfiles: number;
}) {
  const meta = SECTION_META[markerType];
  // 곳 수는 화면 버튼과 같이 미지정(id 없음)을 뺀다. 미지정 줄은 표 맨 아래에 순위 없이 둔다.
  const placeCount = items.filter((marker) => marker.id).length;
  const hasUnassigned = items.some((marker) => !marker.id);
  const showChurchCount = markerType === "region";

  return (
    <div className="gmr-block">
      <div className="gmr-block-head">
        <h2>
          {meta.title}
          <span className="gmr-count">{placeCount}곳</span>
        </h2>
        <span className="gmr-note">
          {meta.note}
          {hasUnassigned ? " · 미지정은 맨 아래" : ""}
        </span>
      </div>
      <table className="gmr-table">
        <thead>
          <tr>
            <th className="gmr-col-rank">#</th>
            <th className="gmr-col-name">이름</th>
            <th className="gmr-num">인원</th>
            <th className="gmr-num">비중</th>
            <th className="gmr-num">코치</th>
            <th className="gmr-num">코치이</th>
            <th className="gmr-num">활성 관계</th>
            {showChurchCount ? <th className="gmr-num">교회</th> : null}
            <th className="gmr-col-gen">세대 구성</th>
          </tr>
        </thead>
        <tbody>
          {items.map((marker, index) => (
            <tr key={`${marker.markerType}-${marker.id ?? marker.name}`}>
              <td className="gmr-col-rank">{marker.id ? index + 1 : "–"}</td>
              <td className="gmr-col-name">
                <strong className={marker.id ? undefined : "gmr-muted"}>
                  {marker.name}
                </strong>
                {marker.code ? <span className="gmr-code">{marker.code}</span> : null}
              </td>
              <td className="gmr-num gmr-strong">{marker.profileCount}명</td>
              <td className="gmr-num">
                {formatPercent(marker.profileCount, totalProfiles)}
              </td>
              <td className="gmr-num">{marker.coachCount}</td>
              <td className="gmr-num">{marker.coacheeCount}</td>
              <td className="gmr-num">{marker.relationshipCount}</td>
              {showChurchCount ? (
                <td className="gmr-num">{marker.churchCount ?? "-"}</td>
              ) : null}
              <td className="gmr-col-gen">
                <StackedBar height="2mm" items={marker.generationBreakdown} />
                <BreakdownText items={marker.generationBreakdown} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function GenealogyMapPrintReport({
  data,
  filterSummary,
  markerType,
  printedAt,
}: GenealogyMapPrintReportProps) {
  const markers = data.mapMarkers;
  const countOf = (type: MapMarker["markerType"]) =>
    markers.filter((marker) => marker.markerType === type && marker.id).length;
  const unassignedChurchCount = markers
    .filter((marker) => marker.markerType === "church" && !marker.id)
    .reduce((sum, marker) => sum + marker.profileCount, 0);
  const generationTotal = data.generationStats.reduce(
    (sum, generation) => sum + generation.profileCount,
    0,
  );
  const sections = SECTION_ORDER.filter(
    (type) => markerType === "all" || markerType === type,
  )
    .map((type) => {
      const items = markers
        .filter((marker) => marker.markerType === type)
        .sort(
          (a, b) =>
            Number(a.id === null) - Number(b.id === null) ||
            b.profileCount - a.profileCount ||
            a.name.localeCompare(b.name, "ko"),
        );
      const totalProfiles = items.reduce((sum, marker) => sum + marker.profileCount, 0);
      return { type, items, totalProfiles };
    })
    .filter((section) => section.items.length > 0);
  const filterChips = filterSummary.split(" / ");

  const kpis = [
    { label: "전체 코치", value: data.summaryStats.totalCoaches, unit: "명" },
    { label: "전체 코치이", value: data.summaryStats.totalCoachees, unit: "명" },
    { label: "활성 관계", value: data.summaryStats.totalActiveRelationships, unit: "건" },
    { label: "활동 국가", value: data.summaryStats.totalCountries, unit: "곳" },
    { label: "지역", value: countOf("region"), unit: "곳" },
    { label: "참여 교회", value: countOf("church"), unit: "곳" },
  ];

  return (
    <div className="gmr-report">
      <style>{`
        .gmr-report { display: none; }

        @media print {
          html body.printing-genealogy-map div#genealogy-map-print-area {
            display: none !important;
          }

          html body.printing-genealogy-map div.gmr-report {
            display: block !important;
            color: #0f172a;
            font-size: 8.5pt;
            line-height: 1.35;
            print-color-adjust: exact;
            -webkit-print-color-adjust: exact;
          }

          .gmr-report * { box-sizing: border-box; }
          .gmr-report h1, .gmr-report h2, .gmr-report p { margin: 0; }

          .gmr-header {
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            gap: 6mm;
            padding: 0 0 3mm 0;
            border-bottom: 0.6mm solid #1e2a4a;
          }
          .gmr-eyebrow {
            font-size: 7pt;
            font-weight: 600;
            letter-spacing: 0.12em;
            text-transform: uppercase;
            color: #64748b;
          }
          .gmr-header h1 {
            margin-top: 1mm;
            font-size: 17pt;
            font-weight: 700;
            letter-spacing: -0.01em;
            color: #1e2a4a;
          }
          .gmr-meta { text-align: right; font-size: 7.5pt; color: #64748b; }
          .gmr-meta strong { color: #0f172a; font-weight: 600; }
          .gmr-chips { display: flex; flex-wrap: wrap; gap: 1.5mm; margin-top: 2.5mm; }
          .gmr-chips span {
            border: 1px solid #e2e8f0;
            background: #f8fafc;
            border-radius: 99px;
            padding: 0.6mm 2.5mm;
            font-size: 7.5pt;
            color: #334155;
          }

          .gmr-top {
            display: grid;
            grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
            gap: 4mm;
            margin-top: 4mm;
            break-inside: avoid;
          }
          .gmr-kpis {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 2mm;
          }
          .gmr-kpi {
            border: 1px solid #e2e8f0;
            border-radius: 2mm;
            padding: 2.5mm 3mm;
            background: #ffffff;
          }
          .gmr-kpi:nth-child(-n + 3) { background: #f1f4fa; border-color: #d7deeb; }
          .gmr-kpi p { font-size: 7.5pt; color: #64748b; }
          .gmr-kpi strong {
            display: block;
            margin-top: 0.8mm;
            font-size: 16pt;
            font-weight: 700;
            line-height: 1.1;
            color: #1e2a4a;
            font-variant-numeric: tabular-nums;
          }
          .gmr-kpi strong small { font-size: 8pt; font-weight: 500; color: #64748b; margin-left: 0.6mm; }

          .gmr-gen {
            border: 1px solid #e2e8f0;
            border-radius: 2mm;
            padding: 2.5mm 3mm;
          }
          .gmr-gen-head { display: flex; justify-content: space-between; align-items: baseline; }
          .gmr-gen-head h2 { font-size: 9pt; font-weight: 700; color: #1e2a4a; }
          .gmr-gen-head span { font-size: 7.5pt; color: #64748b; }
          .gmr-gen .gmr-bar { margin-top: 2mm; }
          .gmr-gen-list {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 1mm 4mm;
            margin-top: 2.5mm;
          }
          .gmr-gen-list div {
            display: flex;
            align-items: center;
            gap: 1.5mm;
            font-size: 8pt;
            border-bottom: 1px solid #f1f5f9;
            padding-bottom: 0.6mm;
          }
          .gmr-gen-list i { width: 2.4mm; height: 2.4mm; border-radius: 0.6mm; flex: none; }
          .gmr-gen-list b { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; }
          .gmr-gen-list em { font-style: normal; color: #94a3b8; width: 8mm; text-align: right; }

          .gmr-bar {
            display: flex;
            width: 100%;
            overflow: hidden;
            border-radius: 99px;
            background: #eef2f7;
          }
          .gmr-bar span { display: block; height: 100%; }

          .gmr-unassigned {
            margin-top: 2mm;
            font-size: 7.5pt;
            color: #9a3412;
          }

          .gmr-block { margin-top: 5mm; }
          .gmr-block-head {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 4mm;
            padding-bottom: 1.5mm;
            break-after: avoid;
          }
          .gmr-block-head h2 {
            font-size: 10.5pt;
            font-weight: 700;
            color: #1e2a4a;
            display: flex;
            align-items: baseline;
            gap: 2mm;
          }
          .gmr-count {
            font-size: 8pt;
            font-weight: 600;
            color: #475569;
            background: #eef2f7;
            border-radius: 99px;
            padding: 0.3mm 2mm;
          }
          .gmr-note { font-size: 7pt; color: #94a3b8; }

          .gmr-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
          }
          .gmr-table thead { display: table-header-group; }
          .gmr-table th {
            background: #1e2a4a;
            color: #ffffff;
            font-size: 7pt;
            font-weight: 600;
            text-align: left;
            padding: 1.4mm 2mm;
          }
          .gmr-table th:first-child { border-top-left-radius: 1.2mm; }
          .gmr-table th:last-child { border-top-right-radius: 1.2mm; }
          .gmr-table td {
            padding: 1.5mm 2mm;
            border-bottom: 1px solid #e8edf3;
            vertical-align: middle;
            font-size: 8pt;
          }
          .gmr-table tbody tr { break-inside: avoid; page-break-inside: avoid; }
          .gmr-table tbody tr:nth-child(even) td { background: #f8fafc; }
          .gmr-table .gmr-num { text-align: right; font-variant-numeric: tabular-nums; width: 15mm; }
          .gmr-table .gmr-col-rank { width: 8mm; color: #94a3b8; text-align: center; }
          .gmr-table .gmr-col-name { width: 52mm; }
          .gmr-table .gmr-col-name strong { font-weight: 600; }
          .gmr-table .gmr-col-gen { width: auto; }
          .gmr-strong { font-weight: 700; color: #1e2a4a; }
          .gmr-code {
            margin-left: 1.5mm;
            font-size: 6.5pt;
            color: #64748b;
            border: 1px solid #e2e8f0;
            border-radius: 1mm;
            padding: 0 1mm;
          }
          .gmr-muted { color: #94a3b8; }
          .gmr-breakdown {
            display: flex;
            flex-wrap: wrap;
            gap: 0.5mm 2.5mm;
            margin-top: 1mm;
            font-size: 7pt;
            color: #475569;
          }
          .gmr-breakdown span { display: inline-flex; align-items: center; gap: 0.8mm; }
          .gmr-breakdown i { width: 1.8mm; height: 1.8mm; border-radius: 0.4mm; display: inline-block; }

          .gmr-empty {
            margin-top: 5mm;
            border: 1px dashed #cbd5e1;
            border-radius: 2mm;
            padding: 6mm;
            text-align: center;
            color: #64748b;
          }

          .gmr-footer {
            display: flex;
            justify-content: space-between;
            gap: 4mm;
            margin-top: 5mm;
            padding-top: 2mm;
            border-top: 1px solid #e2e8f0;
            font-size: 6.5pt;
            color: #94a3b8;
            break-inside: avoid;
          }
        }
      `}</style>

      <header className="gmr-header">
        <div>
          <p className="gmr-eyebrow">GO Coaching · 지역 현황 보고서</p>
          <h1>지역별 코칭 분포 현황</h1>
          <div className="gmr-chips">
            {filterChips.map((chip) => (
              <span key={chip}>{chip}</span>
            ))}
          </div>
        </div>
        <div className="gmr-meta">
          <p>
            출력일 <strong>{printedAt || "-"}</strong>
          </p>
        </div>
      </header>

      <div className="gmr-top">
        <div className="gmr-kpis">
          {kpis.map((kpi) => (
            <div className="gmr-kpi" key={kpi.label}>
              <p>{kpi.label}</p>
              <strong>
                {kpi.value}
                <small>{kpi.unit}</small>
              </strong>
            </div>
          ))}
        </div>

        <div className="gmr-gen">
          <div className="gmr-gen-head">
            <h2>세대별 분포</h2>
            <span>총 {generationTotal}명</span>
          </div>
          {data.generationStats.length > 0 ? (
            <>
              <StackedBar height="3.5mm" items={data.generationStats} />
              <div className="gmr-gen-list">
                {data.generationStats.map((generation) => (
                  <div key={generation.generationNumber ?? "missing"}>
                    <i
                      style={{
                        backgroundColor: getGenerationColor(generation.generationNumber),
                      }}
                    />
                    <span>{generation.label}</span>
                    <b>{generation.profileCount}명</b>
                    <em>{formatPercent(generation.profileCount, generationTotal)}</em>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="gmr-muted">세대 통계가 없습니다.</p>
          )}
          {unassignedChurchCount > 0 ? (
            <p className="gmr-unassigned">
              소속 교회 미지정 회원 {unassignedChurchCount}명
            </p>
          ) : null}
        </div>
      </div>

      {sections.length === 0 ? (
        <div className="gmr-empty">표시할 국가·지역·교회 데이터가 없습니다.</div>
      ) : (
        sections.map((section) => (
          <PlaceTable
            items={section.items}
            key={section.type}
            markerType={section.type}
            totalProfiles={section.totalProfiles}
          />
        ))
      )}

      <footer className="gmr-footer">
        <span>
          비중 = 같은 구분(국가·지역·교회) 안에서 차지하는 인원 비율 · 교회는 회원 본인 소속 교회 기준
        </span>
        <span>GO Coaching</span>
      </footer>
    </div>
  );
}
