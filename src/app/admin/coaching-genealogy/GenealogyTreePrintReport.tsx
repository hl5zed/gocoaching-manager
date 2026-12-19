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

// 계보도 인쇄 전용 보고서. 화면에서는 숨기고, 인쇄할 때만 보인다.
// 화면의 피라미드 그림은 인원이 늘면 이름이 겹치므로, 인쇄에서는 그림 대신
// "계보 명단"(들여쓰기 = 코칭 관계) 표로 모든 회원을 빠짐없이 보여 준다.

function displayValue(value: string | null) {
  return value && value.trim().length > 0 ? value : "미지정";
}

function generationBadge(generationNumber: number | null) {
  return generationNumber === null ? "G?" : `G${generationNumber}`;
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

    /* 화면용 피라미드 그림·통계 칸은 인쇄에서 뺀다. */
    html body.printing-genealogy-tree #genealogy-tree-print-area .genealogy-print-content {
      display: none !important;
    }

    .gtr-print * { box-sizing: border-box; }
    .gtr-print h1, .gtr-print h2, .gtr-print p { margin: 0; }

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

    /* 요약 띠 */
    .gtr-band {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr)) minmax(0, 2.4fr);
      gap: 1.5mm;
      margin-bottom: 3mm;
      break-inside: avoid;
    }
    .gtr-kpi {
      border: 1px solid #e2e8f0;
      border-radius: 1.5mm;
      padding: 1.6mm 2.2mm;
    }
    .gtr-kpi p { font-size: 7pt; color: #64748b; }
    .gtr-kpi strong {
      display: block;
      margin-top: 0.4mm;
      font-size: 12pt;
      font-weight: 700;
      line-height: 1.1;
      color: #1e2a4a;
      font-variant-numeric: tabular-nums;
    }
    .gtr-kpi strong small { font-size: 7pt; font-weight: 500; color: #64748b; margin-left: 0.5mm; }
    .gtr-gen p { display: flex; justify-content: space-between; }
    .gtr-gen-legend { display: flex; flex-wrap: wrap; gap: 1mm 3mm; margin-top: 1.3mm; font-size: 7pt; color: #334155; }
    .gtr-gen-legend span { display: inline-flex; align-items: center; gap: 1mm; }
    .gtr-gen-legend i { width: 2.2mm; height: 2.2mm; border-radius: 0.5mm; display: inline-block; }
    .gtr-gen-legend em { font-style: normal; color: #94a3b8; }
    .gtr-print .gmr-bar {
      display: flex;
      width: 100%;
      margin-top: 1.2mm;
      overflow: hidden;
      border-radius: 99px;
      background: #eef2f7;
    }
    .gtr-print .gmr-bar span { display: block; height: 100%; }

    /* 계보 명단 표 */
    .gtr-section-title {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin: 0 0 1.5mm 0;
      break-after: avoid;
    }
    .gtr-section-title h2 { font-size: 10.5pt; font-weight: 700; color: #1e2a4a; }
    .gtr-section-title span { font-size: 7pt; color: #94a3b8; }
    .gtr-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 7.5pt;
      line-height: 1.35;
    }
    .gtr-table thead { display: table-header-group; }
    .gtr-table th {
      text-align: left;
      font-weight: 600;
      font-size: 7pt;
      color: #475569;
      background: #f1f4fa;
      border-bottom: 1px solid #cbd5e1;
      padding: 1.2mm 1.5mm;
    }
    .gtr-table td {
      padding: 1mm 1.5mm;
      border-bottom: 1px solid #eef2f7;
      vertical-align: top;
      overflow-wrap: anywhere;
    }
    .gtr-table tr { break-inside: avoid; }
    .gtr-table tr.gtr-root td { border-top: 1px solid #cbd5e1; }
    .gtr-table tr.gtr-root td.gtr-name-cell b { font-size: 8.5pt; }
    .gtr-table tr.gtr-selected td { background: #fff7d6; }
    .gtr-table td.gtr-num { text-align: right; font-variant-numeric: tabular-nums; }
    .gtr-table th.gtr-num { text-align: right; }
    .gtr-name { display: flex; align-items: flex-start; gap: 1.2mm; }
    .gtr-branch { color: #94a3b8; flex: none; }
    .gtr-badge {
      flex: none;
      font-size: 6.5pt;
      font-weight: 700;
      color: #ffffff;
      border-radius: 1mm;
      padding: 0.2mm 1.2mm;
    }
    .gtr-name b { font-weight: 700; color: #0f172a; }
    .gtr-name small { display: block; font-size: 6.5pt; color: #94a3b8; font-weight: 400; }
    .gtr-muted { color: #94a3b8; }
    .gtr-sub { display: block; color: #64748b; font-size: 6.8pt; }

    /* 확인 필요 */
    .gtr-check {
      margin-top: 3mm;
      border: 1px solid #f5d48a;
      background: #fffbeb;
      border-radius: 1.5mm;
      padding: 2mm 3mm;
      font-size: 7.5pt;
      break-inside: avoid;
    }
    .gtr-check h2 { font-size: 8.5pt; font-weight: 700; color: #92400e; margin-bottom: 1mm !important; }
    .gtr-check ul { margin: 0; padding-left: 4mm; }

    .gtr-footer {
      margin-top: 2.5mm !important;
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

export type TreeRow = {
  key: string;
  node: GenealogyNode;
  depth: number;
  isLastSibling: boolean;
  /** 이미 위에서 한 번 나온 회원(코치가 둘 이상인 경우). 하위는 다시 펼치지 않는다. */
  repeated: boolean;
  coachNames: string[];
};

function compareNodes(a: GenealogyNode, b: GenealogyNode) {
  const genA = a.generationNumber ?? Number.MAX_SAFE_INTEGER;
  const genB = b.generationNumber ?? Number.MAX_SAFE_INTEGER;
  if (genA !== genB) {
    return genA - genB;
  }
  return a.label.localeCompare(b.label, "ko");
}

// 화면의 계보 명단(GenealogyTreeListView)도 같은 순서를 쓰도록 함께 쓴다.
export function buildTreeRows(
  data: Pick<CoachingGenealogyData, "nodes" | "edges">,
): TreeRow[] {
  const nodeById = new Map(data.nodes.map((node) => [node.id, node]));
  const childrenById = new Map<string, Set<string>>();
  const coachesById = new Map<string, Set<string>>();

  for (const edge of data.edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) {
      continue;
    }
    if (!childrenById.has(edge.source)) {
      childrenById.set(edge.source, new Set());
    }
    childrenById.get(edge.source)?.add(edge.target);
    if (!coachesById.has(edge.target)) {
      coachesById.set(edge.target, new Set());
    }
    coachesById.get(edge.target)?.add(edge.source);
  }

  const sortedIds = (ids: Iterable<string>) =>
    Array.from(ids)
      .map((id) => nodeById.get(id))
      .filter((node): node is GenealogyNode => node !== undefined)
      .sort(compareNodes);

  const coachNamesOf = (id: string) =>
    sortedIds(coachesById.get(id) ?? []).map((node) => node.label);

  const rows: TreeRow[] = [];
  const shown = new Set<string>();

  const visit = (node: GenealogyNode, depth: number, isLastSibling: boolean) => {
    const repeated = shown.has(node.id);
    rows.push({
      key: `${rows.length}-${node.id}`,
      node,
      depth,
      isLastSibling,
      repeated,
      coachNames: coachNamesOf(node.id),
    });
    if (repeated) {
      return;
    }
    shown.add(node.id);
    const children = sortedIds(childrenById.get(node.id) ?? []);
    children.forEach((child, index) =>
      visit(child, depth + 1, index === children.length - 1),
    );
  };

  // 코치가 없는 회원부터(루트) 펼치고, 순환 관계 등으로 남은 회원은 뒤에 붙인다.
  const roots = data.nodes
    .filter((node) => (coachesById.get(node.id)?.size ?? 0) === 0)
    .sort(compareNodes);
  roots.forEach((root) => visit(root, 0, true));
  for (const node of [...data.nodes].sort(compareNodes)) {
    if (!shown.has(node.id)) {
      visit(node, 0, true);
    }
  }

  return rows;
}

export function getGenealogyKpis(data: CoachingGenealogyData) {
  return [
    { label: "전체 코치", value: data.summaryStats.totalCoaches, unit: "명" },
    { label: "전체 코치이", value: data.summaryStats.totalCoachees, unit: "명" },
    { label: "활성 관계", value: data.summaryStats.totalActiveRelationships, unit: "건" },
    { label: "최대 세대", value: data.summaryStats.maxGeneration, unit: "세대" },
    { label: "활동 국가", value: data.summaryStats.totalCountries, unit: "곳" },
    { label: "참여 교회", value: data.summaryStats.totalChurches, unit: "곳" },
  ];
}

export function GenealogyTreePrintBody({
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
  const kpis = getGenealogyKpis(data);
  const rows = buildTreeRows(data);
  const missingGeneration = data.nodes
    .filter((node) => node.generationNumber === null)
    .sort(compareNodes);
  const coachless = new Set(
    rows.filter((row) => row.coachNames.length === 0).map((row) => row.node.id),
  );

  return (
    <div className="gtr-print">
      <div className="gtr-band">
        {kpis.map((kpi) => (
          <div className="gtr-kpi" key={kpi.label}>
            <p>{kpi.label}</p>
            <strong>
              {kpi.value}
              <small>{kpi.unit}</small>
            </strong>
          </div>
        ))}
        <div className="gtr-kpi gtr-gen">
          <p>
            <span>세대별 분포</span>
            <span>총 {generationTotal}명</span>
          </p>
          <StackedBar height="2.5mm" items={data.generationStats} />
          <div className="gtr-gen-legend">
            {data.generationStats.map((generation) => (
              <span key={generation.generationNumber ?? "missing"}>
                <i
                  style={{
                    backgroundColor: getGenerationColor(generation.generationNumber),
                  }}
                />
                {generation.generationNumber === null
                  ? "미지정"
                  : `G${generation.generationNumber}`}{" "}
                {generation.profileCount}명
                <em>{formatPercent(generation.profileCount, generationTotal)}</em>
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="gtr-section-title">
        <h2>계보 명단</h2>
        <span>들여쓰기 = 코칭 관계(코치 아래에 코치이) · 색 = 세대</span>
      </div>
      <table className="gtr-table">
        <colgroup>
          <col style={{ width: "27%" }} />
          <col style={{ width: "9%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "22%" }} />
          <col style={{ width: "21%" }} />
          <col style={{ width: "10%" }} />
        </colgroup>
        <thead>
          <tr>
            <th>회원 (계보)</th>
            <th>역할</th>
            <th>국가</th>
            <th>계보 소속 · 그룹</th>
            <th>소속 교회</th>
            <th className="gtr-num">코치이</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const { node } = row;
            const classNames = [
              row.depth === 0 ? "gtr-root" : "",
              selectedNode?.id === node.id ? "gtr-selected" : "",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <tr className={classNames || undefined} key={row.key}>
                <td className="gtr-name-cell">
                  <div
                    className="gtr-name"
                    style={{ paddingLeft: `${row.depth * 4.5}mm` }}
                  >
                    {row.depth > 0 ? (
                      <span className="gtr-branch">{row.isLastSibling ? "└" : "├"}</span>
                    ) : null}
                    <span
                      className="gtr-badge"
                      style={{ backgroundColor: getGenerationColor(node.generationNumber) }}
                    >
                      {generationBadge(node.generationNumber)}
                    </span>
                    <span>
                      <b>{node.label}</b>
                      {row.repeated ? <small>위에 이미 표시된 회원</small> : null}
                      {row.coachNames.length > 1 ? (
                        <small>코치: {row.coachNames.join(", ")}</small>
                      ) : null}
                    </span>
                  </div>
                </td>
                <td>
                  {node.primaryRole ? getRoleLabel(node.primaryRole) : (
                    <span className="gtr-muted">미지정</span>
                  )}
                  {node.ministryPosition ? (
                    <span className="gtr-sub">{node.ministryPosition}</span>
                  ) : null}
                </td>
                <td>
                  {node.countryName ? (
                    node.countryCode ? `${node.countryName} (${node.countryCode})` : node.countryName
                  ) : (
                    <span className="gtr-muted">미지정</span>
                  )}
                </td>
                <td>
                  {node.churchName ? node.churchName : <span className="gtr-muted">미지정</span>}
                  {node.groupName ? <span className="gtr-sub">{node.groupName}</span> : null}
                </td>
                <td>
                  {node.profileChurchName ? (
                    node.profileChurchName
                  ) : (
                    <span className="gtr-muted">{displayValue(null)}</span>
                  )}
                </td>
                <td className="gtr-num">
                  {node.activeCoacheeCount > 0 ? `${node.activeCoacheeCount}명` : (
                    <span className="gtr-muted">0명</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {missingGeneration.length > 0 ? (
        <div className="gtr-check">
          <h2>확인 필요 · 세대 미지정 {missingGeneration.length}명</h2>
          <ul>
            {missingGeneration.map((node) => (
              <li key={node.id}>
                {node.label}
                {coachless.has(node.id) ? " · 담당 코치 없음" : ""}
                {" "}— 배정 관리에서 세대를 입력하면 계보에 정확히 표시됩니다.
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="gtr-footer">
        계보 소속 = 그룹이 속한 교회 기준 · 소속 교회 = 회원 본인 소속 교회 기준
        {selectedNode ? ` · 노란 줄 = 선택한 회원(${selectedNode.label})` : ""}
      </p>
    </div>
  );
}
