"use client";

import { getRoleLabel } from "@/lib/ui/labels";
import type {
  CoachingGenealogyData,
  GenealogyNode,
} from "@/lib/api/admin/coaching-genealogy";
import {
  StackedBar,
  formatPercent,
  getGenerationColor,
} from "./GenealogyMapPrintReport";

// 계보도 인쇄 전용 머리글·요약 칸. 화면에서는 숨기고, 인쇄할 때만 보인다.
// 트리 그림은 화면의 GenealogyTreeView를 그대로 쓰고, 둘레만 보고서 모양으로 꾸민다.

function displayValue(value: string | null) {
  return value && value.trim().length > 0 ? value : "미지정";
}

const TREE_PRINT_STYLE = `
  .gtr-print { display: none; }

  @media print {
    html body.printing-genealogy-tree .gtr-print {
      display: block !important;
      color: #0f172a;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }
    html body.printing-genealogy-tree aside.gtr-print { display: grid !important; }

    .gtr-print * { box-sizing: border-box; }
    .gtr-print h1, .gtr-print h2, .gtr-print p, .gtr-print dl, .gtr-print dd { margin: 0; }

    /* 머리글 */
    html body.printing-genealogy-tree .gtr-header {
      display: flex !important;
      justify-content: space-between;
      align-items: flex-end;
      gap: 6mm;
      margin: 0 0 3mm 0;
      padding: 0 0 2.5mm 0;
      border-bottom: 0.6mm solid #1e2a4a;
      break-after: avoid;
    }
    .gtr-eyebrow {
      font-size: 7pt;
      font-weight: 600;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #64748b;
    }
    .gtr-header h1 {
      margin-top: 1mm !important;
      font-size: 17pt;
      font-weight: 700;
      line-height: 1.2;
      letter-spacing: -0.01em;
      color: #1e2a4a;
    }
    .gtr-chips { display: flex; flex-wrap: wrap; gap: 1.5mm; margin-top: 2mm; }
    .gtr-chips span {
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      border-radius: 99px;
      padding: 0.6mm 2.5mm;
      font-size: 7.5pt;
      color: #334155;
    }
    .gtr-meta { text-align: right; font-size: 7.5pt; line-height: 1.5; color: #64748b; }
    .gtr-meta strong { color: #0f172a; font-weight: 600; }

    /* 본문 배치: 트리 | 요약 칸 */
    html body.printing-genealogy-tree #genealogy-tree-print-area .genealogy-print-content {
      grid-template-columns: minmax(0, 1fr) 68mm !important;
      gap: 4mm !important;
    }
    html body.printing-genealogy-tree #genealogy-tree-print-area .genealogy-print-main {
      border: 1px solid #e2e8f0 !important;
      border-radius: 2mm !important;
      padding: 3mm !important;
      background: #ffffff !important;
    }
    html body.printing-genealogy-tree #genealogy-tree-print-area .genealogy-tree-svg-shell {
      border: 0 !important;
      background: #ffffff !important;
    }
    html body.printing-genealogy-tree #genealogy-tree-print-area svg.genealogy-tree-svg {
      height: 150mm !important;
      max-height: 150mm !important;
    }
    /* 데이터 점검 경고는 화면용이라 인쇄에서는 뺀다. */
    html body.printing-genealogy-tree #genealogy-tree-print-area .space-y-4 > .space-y-2 {
      display: none !important;
    }
    html body.printing-genealogy-tree .gtr-tree-title {
      display: flex !important;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 2mm;
      font-size: 7.5pt;
      color: #94a3b8;
    }
    .gtr-tree-title h2 { font-size: 10.5pt; font-weight: 700; color: #1e2a4a; }

    /* 요약 칸 */
    html body.printing-genealogy-tree aside.gtr-side {
      gap: 3mm;
      align-content: start;
      min-width: 0;
    }
    .gtr-card {
      border: 1px solid #e2e8f0;
      border-radius: 2mm;
      padding: 2.5mm 3mm;
      break-inside: avoid;
      background: #ffffff;
    }
    .gtr-card h2 {
      font-size: 9pt;
      font-weight: 700;
      color: #1e2a4a;
      margin-bottom: 2mm !important;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .gtr-card h2 span { font-size: 7.5pt; font-weight: 500; color: #64748b; }
    .gtr-kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.5mm; }
    .gtr-kpi {
      border: 1px solid #e2e8f0;
      border-radius: 1.5mm;
      padding: 1.8mm 2.2mm;
    }
    .gtr-kpi:nth-child(-n + 2) { background: #f1f4fa; border-color: #d7deeb; }
    .gtr-kpi p { font-size: 7pt; color: #64748b; }
    .gtr-kpi strong {
      display: block;
      margin-top: 0.5mm;
      font-size: 13pt;
      font-weight: 700;
      line-height: 1.1;
      color: #1e2a4a;
      font-variant-numeric: tabular-nums;
    }
    .gtr-kpi strong small { font-size: 7pt; font-weight: 500; color: #64748b; margin-left: 0.5mm; }

    .gtr-print .gmr-bar {
      display: flex;
      width: 100%;
      overflow: hidden;
      border-radius: 99px;
      background: #eef2f7;
    }
    .gtr-print .gmr-bar span { display: block; height: 100%; }
    .gtr-gen-list { display: grid; gap: 0.8mm; margin-top: 2mm; }
    .gtr-gen-list div {
      display: flex;
      align-items: center;
      gap: 1.5mm;
      font-size: 7.5pt;
      border-bottom: 1px solid #f1f5f9;
      padding-bottom: 0.5mm;
    }
    .gtr-gen-list i { width: 2.2mm; height: 2.2mm; border-radius: 0.5mm; flex: none; }
    .gtr-gen-list b { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; }
    .gtr-gen-list em { font-style: normal; color: #94a3b8; width: 8mm; text-align: right; }

    .gtr-person-name { font-size: 11pt; font-weight: 700; color: #1e2a4a; }
    .gtr-person-tags { display: flex; flex-wrap: wrap; gap: 1mm; margin: 1mm 0 2mm 0; }
    .gtr-person-tags span {
      font-size: 6.5pt;
      font-weight: 600;
      border-radius: 99px;
      padding: 0.3mm 1.8mm;
      color: #ffffff;
    }
    .gtr-person-tags span.gtr-tag-plain { background: #eef2f7; color: #475569; }
    .gtr-list { display: grid; gap: 0.8mm; }
    .gtr-list div {
      display: flex;
      justify-content: space-between;
      gap: 2mm;
      font-size: 7.5pt;
      border-bottom: 1px solid #f1f5f9;
      padding-bottom: 0.5mm;
    }
    .gtr-list dt { color: #64748b; flex: none; }
    .gtr-list dd { font-weight: 600; text-align: right; min-width: 0; overflow-wrap: anywhere; }
    .gtr-empty { font-size: 7.5pt; color: #94a3b8; }

    .gtr-footer {
      font-size: 6.5pt;
      color: #94a3b8;
      line-height: 1.4;
    }
  }
`;

export function GenealogyTreePrintHeader({
  data,
  filterSummary,
  printedAt,
}: {
  data: CoachingGenealogyData;
  filterSummary: string;
  printedAt: string;
}) {
  return (
    <header className="gtr-print gtr-header">
      <style>{TREE_PRINT_STYLE}</style>
      <div>
        <p className="gtr-eyebrow">GO Coaching · 코칭 계보 보고서</p>
        <h1>세대별 코칭 계보도</h1>
        <div className="gtr-chips">
          {filterSummary.split(" / ").map((chip) => (
            <span key={chip}>{chip}</span>
          ))}
        </div>
      </div>
      <div className="gtr-meta">
        <p>
          출력일 <strong>{printedAt || "-"}</strong>
        </p>
        <p>
          표시 인원 <strong>{data.nodes.length}명</strong> · 관계{" "}
          <strong>{data.edges.length}건</strong>
        </p>
      </div>
    </header>
  );
}

export function GenealogyTreePrintTitle() {
  return (
    <div className="gtr-print gtr-tree-title">
      <h2>계보 트리</h2>
      <span>선 = 코칭 관계 · 색 = 세대</span>
    </div>
  );
}

export function GenealogyTreePrintSide({
  data,
  selectedNode,
}: {
  data: CoachingGenealogyData;
  selectedNode: GenealogyNode | null;
}) {
  const generationTotal = data.generationStats.reduce(
    (sum, generation) => sum + generation.profileCount,
    0,
  );
  const kpis = [
    { label: "전체 코치", value: data.summaryStats.totalCoaches, unit: "명" },
    { label: "전체 코치이", value: data.summaryStats.totalCoachees, unit: "명" },
    { label: "활성 관계", value: data.summaryStats.totalActiveRelationships, unit: "건" },
    { label: "최대 세대", value: data.summaryStats.maxGeneration, unit: "세대" },
    { label: "활동 국가", value: data.summaryStats.totalCountries, unit: "곳" },
    { label: "참여 교회", value: data.summaryStats.totalChurches, unit: "곳" },
  ];

  return (
    <aside className="gtr-print gtr-side">
      <div className="gtr-card">
        <h2>핵심 현황</h2>
        <div className="gtr-kpis">
          {kpis.map((kpi) => (
            <div className="gtr-kpi" key={kpi.label}>
              <p>{kpi.label}</p>
              <strong>
                {kpi.value}
                <small>{kpi.unit}</small>
              </strong>
            </div>
          ))}
        </div>
      </div>

      <div className="gtr-card">
        <h2>
          세대별 분포 <span>총 {generationTotal}명</span>
        </h2>
        {data.generationStats.length > 0 ? (
          <>
            <StackedBar height="3mm" items={data.generationStats} />
            <div className="gtr-gen-list">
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
          <p className="gtr-empty">세대 통계가 없습니다.</p>
        )}
      </div>

      <div className="gtr-card">
        <h2>선택 회원</h2>
        {selectedNode ? (
          <>
            <p className="gtr-person-name">{selectedNode.label}</p>
            <div className="gtr-person-tags">
              <span
                style={{
                  backgroundColor: getGenerationColor(selectedNode.generationNumber),
                }}
              >
                {selectedNode.generationNumber
                  ? `${selectedNode.generationNumber}세대`
                  : "세대 미지정"}
              </span>
              {selectedNode.primaryRole ? (
                <span className="gtr-tag-plain">
                  {getRoleLabel(selectedNode.primaryRole)}
                </span>
              ) : null}
            </div>
            <dl className="gtr-list">
              <div>
                <dt>국가</dt>
                <dd>
                  {selectedNode.countryName
                    ? selectedNode.countryCode
                      ? `${selectedNode.countryName} (${selectedNode.countryCode})`
                      : selectedNode.countryName
                    : "미지정"}
                </dd>
              </div>
              <div>
                <dt>계보 소속</dt>
                <dd>{displayValue(selectedNode.churchName)}</dd>
              </div>
              <div>
                <dt>그룹</dt>
                <dd>{displayValue(selectedNode.groupName)}</dd>
              </div>
              <div>
                <dt>소속 교회</dt>
                <dd>{displayValue(selectedNode.profileChurchName)}</dd>
              </div>
              <div>
                <dt>코치이</dt>
                <dd>{selectedNode.activeCoacheeCount}명</dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="gtr-empty">
            선택된 회원이 없습니다. 트리에서 회원을 선택한 뒤 인쇄하면 상세 정보가 함께 나옵니다.
          </p>
        )}
      </div>

      <p className="gtr-footer">
        계보 소속 = 그룹이 속한 교회 기준 · 소속 교회 = 회원 본인 소속 교회 기준
      </p>
    </aside>
  );
}
