"use client";

import { useMemo, type KeyboardEvent } from "react";
import type {
  GenealogyDiagnostics,
  GenealogyEdge,
  GenealogyNode,
} from "@/lib/api/admin/coaching-genealogy";
import { buildTreeRows } from "./GenealogyTreePrintReport";

// 계보 트리 "그림" 보기: 조직도형 배치.
// 코치 바로 아래에 코치이를 놓고 칸마다 자리를 따로 잡아 겹치지 않게 한다.
// 순서는 명단 보기·인쇄와 같은 buildTreeRows를 쓴다.

type GenealogyTreeViewProps = {
  diagnostics: GenealogyDiagnostics;
  edges: GenealogyEdge[];
  filterCountryId?: string | null;
  filterGenerationNumber?: number | null;
  relationshipStatus?: string | null;
  nodes: GenealogyNode[];
  onSelectNode: (nodeId: string) => void;
  selectedNodeId: string | null;
};

type GenerationKey = 1 | 2 | 3 | 4;

type NodeColors = {
  fill: string;
  stroke: string;
  sub: string;
  text: string;
  title: string;
};

type TreeBox = {
  node: GenealogyNode;
  /** 계보상 바로 위 코치(그림의 부모). 루트는 null */
  parentId: string | null;
  /** 코치이가 많아 세로로 쌓인 칸 */
  stacked: boolean;
  x: number;
  y: number;
};

type TreeItem = { node: GenealogyNode; children: TreeItem[] };

// 세대 값이 없는 회원은 회색으로 구분한다.
const UNKNOWN_COLORS: NodeColors = {
  fill: "#F1F5F9",
  stroke: "#64748B",
  sub: "#64748B",
  text: "#475569",
  title: "#1E293B",
};

const GENERATIONS: GenerationKey[] = [1, 2, 3, 4];

const GEN_COLORS: Record<GenerationKey, NodeColors> = {
  1: {
    fill: "#EEEDFE",
    stroke: "#534AB7",
    sub: "#534AB7",
    text: "#3C3489",
    title: "#26215C",
  },
  2: {
    fill: "#E1F5EE",
    stroke: "#0F6E56",
    sub: "#0F6E56",
    text: "#085041",
    title: "#04342C",
  },
  3: {
    fill: "#FAEEDA",
    stroke: "#BA7517",
    sub: "#BA7517",
    text: "#633806",
    title: "#412402",
  },
  4: {
    fill: "#FAECE7",
    stroke: "#993C1D",
    sub: "#993C1D",
    text: "#712B13",
    title: "#4A1B0C",
  },
};

const CARD_W = 156;
const CARD_H = 58;
const GAP_X = 22;
const ROW_GAP = 48;
const STACK_GAP = 10;
const MARGIN = 18;
/** 하위가 없는 코치이가 이 수 이상이면 옆으로 펼치지 않고 세로로 쌓는다. */
const STACK_MIN = 2;
/** 세로로 쌓을 때 한 줄(열)에 넣는 최대 인원 */
const STACK_ROWS = 6;
/** 맨 위 코치 묶음 사이 여백(칸 너비 비율) */
const ROOT_GAP = 0.35;

function colorsFor(generationNumber: number | null): NodeColors {
  if (typeof generationNumber !== "number" || !Number.isFinite(generationNumber)) {
    return UNKNOWN_COLORS;
  }

  if (generationNumber <= 1) {
    return GEN_COLORS[1];
  }

  if (generationNumber === 2 || generationNumber === 3) {
    return GEN_COLORS[generationNumber];
  }

  return GEN_COLORS[4];
}

function generationLabel(generationNumber: number | null) {
  return typeof generationNumber === "number" && Number.isFinite(generationNumber)
    ? `G${generationNumber}`
    : "G?";
}

function statusLabel(status: string | null | undefined) {
  if (status === "paused") {
    return "일시중지";
  }

  if (status === "ended") {
    return "종료";
  }

  if (status === "archived") {
    return "보관";
  }

  return "활성";
}

function locationSummary(node: GenealogyNode) {
  const country = node.countryCode ?? node.countryName;
  const place = node.churchName ?? node.organizationName;
  const summary = [country, place].filter(Boolean).join(" · ");

  return summary.length > 0 ? summary : "지역 미지정";
}

// 칸에 마우스를 올리면 잘린 글자 없이 전체 정보를 보여 준다.
function affiliationTooltip(node: GenealogyNode) {
  const lines = [
    `${node.label} (${generationLabel(node.generationNumber)})`,
    `계보 소속: ${locationSummary(node)}`,
  ];

  if (node.groupName) {
    lines.push(`그룹: ${node.groupName}`);
  }

  if (node.profileChurchName && node.profileChurchId !== node.churchId) {
    lines.push(`소속 교회: ${node.profileChurchName}`);
  }

  lines.push(`코치이 ${node.activeCoacheeCount}명`);

  return lines.join("\n");
}

/** 한글 기준 글자 폭을 어림해 칸 너비에 맞게 자른다. */
function fitText(value: string, maxWidth: number, fontSize: number) {
  let width = 0;
  let result = "";

  for (const char of value) {
    const charWidth = char.charCodeAt(0) < 256 ? fontSize * 0.56 : fontSize * 0.98;
    if (width + charWidth > maxWidth) {
      return `${result.slice(0, Math.max(1, result.length - 1))}…`;
    }
    width += charWidth;
    result += char;
  }

  return result;
}

function buildTreeItems(nodes: GenealogyNode[], edges: GenealogyEdge[]) {
  const roots: TreeItem[] = [];
  const stack: TreeItem[] = [];

  for (const row of buildTreeRows({ nodes, edges })) {
    // 코치가 둘 이상인 회원은 처음 나온 자리에만 그리고, 나머지 관계는 점선으로 잇는다.
    if (row.repeated) {
      continue;
    }

    const item: TreeItem = { node: row.node, children: [] };
    const parent = row.depth > 0 ? stack[row.depth - 1] : undefined;

    if (parent) {
      parent.children.push(item);
    } else {
      roots.push(item);
    }

    stack.length = row.depth;
    stack[row.depth] = item;
  }

  return roots;
}

function computeTreeLayout(nodes: GenealogyNode[], edges: GenealogyEdge[]) {
  const boxes = new Map<string, TreeBox>();
  const slotCenter = (slot: number) => MARGIN + slot * (CARD_W + GAP_X) + CARD_W / 2;
  const rowY = (depth: number) => MARGIN + depth * (CARD_H + ROW_GAP);

  function setBox(node: GenealogyNode, centerX: number, y: number, parentId: string | null, stacked: boolean) {
    boxes.set(node.id, { node, parentId, stacked, x: centerX - CARD_W / 2, y });
  }

  // 반환값: 차지한 칸 수와 이 회원 칸의 가운데 x
  function place(item: TreeItem, depth: number, startSlot: number, parentId: string | null): { center: number; used: number } {
    const y = rowY(depth);

    if (item.children.length === 0) {
      const center = slotCenter(startSlot);
      setBox(item.node, center, y, parentId, false);
      return { center, used: 1 };
    }

    const allLeaves = item.children.every((child) => child.children.length === 0);

    if (allLeaves && item.children.length >= STACK_MIN) {
      const columns = Math.ceil(item.children.length / STACK_ROWS);
      item.children.forEach((child, index) => {
        const column = Math.floor(index / STACK_ROWS);
        const row = index % STACK_ROWS;
        setBox(
          child.node,
          slotCenter(startSlot + column),
          rowY(depth + 1) + row * (CARD_H + STACK_GAP),
          item.node.id,
          true,
        );
      });
      const center = (slotCenter(startSlot) + slotCenter(startSlot + columns - 1)) / 2;
      setBox(item.node, center, y, parentId, false);
      return { center, used: columns };
    }

    let slot = startSlot;
    let firstCenter = 0;
    let lastCenter = 0;
    item.children.forEach((child, index) => {
      const placed = place(child, depth + 1, slot, item.node.id);
      if (index === 0) {
        firstCenter = placed.center;
      }
      lastCenter = placed.center;
      slot += placed.used;
    });
    const center = (firstCenter + lastCenter) / 2;
    setBox(item.node, center, y, parentId, false);
    return { center, used: slot - startSlot };
  }

  let slot = 0;
  for (const root of buildTreeItems(nodes, edges)) {
    slot += place(root, 0, slot, null).used + ROOT_GAP;
  }

  let maxRight = 0;
  let maxBottom = 0;
  for (const box of boxes.values()) {
    maxRight = Math.max(maxRight, box.x + CARD_W);
    maxBottom = Math.max(maxBottom, box.y + CARD_H);
  }

  return {
    boxes,
    height: Math.max(maxBottom + MARGIN, 160),
    width: Math.max(maxRight + MARGIN, 320),
  };
}

function buildHighlightedPath(selectedNodeId: string | null, edges: GenealogyEdge[]) {
  const highlightedEdgeIds = new Set<string>();
  const highlightedNodeIds = new Set<string>();
  const incomingEdges = new Map<string, GenealogyEdge[]>();

  for (const edge of edges) {
    const existing = incomingEdges.get(edge.target) ?? [];
    existing.push(edge);
    incomingEdges.set(edge.target, existing);
  }

  function visit(nodeId: string) {
    if (highlightedNodeIds.has(nodeId)) {
      return;
    }

    highlightedNodeIds.add(nodeId);

    for (const edge of incomingEdges.get(nodeId) ?? []) {
      highlightedEdgeIds.add(edge.id);
      visit(edge.source);
    }
  }

  if (selectedNodeId) {
    visit(selectedNodeId);
  }

  return { highlightedEdgeIds, highlightedNodeIds };
}

function nodeMatchesFilters({
  filterCountryId,
  filterGenerationNumber,
  node,
}: {
  filterCountryId?: string | null;
  filterGenerationNumber?: number | null;
  node: GenealogyNode;
}) {
  if (filterCountryId && node.countryId !== filterCountryId) {
    return false;
  }

  if (
    typeof filterGenerationNumber === "number" &&
    node.generationNumber !== filterGenerationNumber
  ) {
    return false;
  }

  return true;
}

function edgePath(source: TreeBox, target: TreeBox) {
  const sourceX = source.x + CARD_W / 2;
  const sourceBottom = source.y + CARD_H;
  const busY = sourceBottom + ROW_GAP / 2;

  if (target.parentId === source.node.id && target.stacked) {
    // 세로로 쌓인 코치이: 칸 왼쪽 세로줄에서 가지를 뻗는다.
    const busX = target.x - GAP_X / 2;
    const targetMidY = target.y + CARD_H / 2;
    return `M${sourceX},${sourceBottom} V${busY} H${busX} V${targetMidY} H${target.x}`;
  }

  if (target.parentId === source.node.id) {
    const targetX = target.x + CARD_W / 2;
    return `M${sourceX},${sourceBottom} V${busY} H${targetX} V${target.y}`;
  }

  // 두 번째 코치 등 계보 그림 밖의 관계: 곧게 잇는다.
  return `M${sourceX},${sourceBottom} L${target.x + CARD_W / 2},${target.y}`;
}

function TreeCard({
  box,
  dimmed,
  highlighted,
  onSelectNode,
  selected,
}: {
  box: TreeBox;
  dimmed: boolean;
  highlighted: boolean;
  onSelectNode: (nodeId: string) => void;
  selected: boolean;
}) {
  const { node, x, y } = box;
  const colors = colorsFor(node.generationNumber);
  const opacity = highlighted || selected ? 1 : dimmed ? 0.3 : 1;
  const badge = generationLabel(node.generationNumber);
  const textWidth = CARD_W - 20;

  function handleKeyDown(event: KeyboardEvent<SVGGElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelectNode(node.id);
    }
  }

  return (
    <g
      aria-label={`${node.label} ${badge}`}
      className="cursor-pointer outline-none"
      onClick={() => onSelectNode(node.id)}
      onKeyDown={handleKeyDown}
      opacity={opacity}
      role="button"
      tabIndex={0}
      transform={`translate(${x} ${y})`}
    >
      <title>{affiliationTooltip(node)}</title>
      <rect
        fill={colors.fill}
        height={CARD_H}
        rx={9}
        stroke={colors.stroke}
        strokeWidth={selected ? 2.8 : highlighted ? 2 : 1}
        width={CARD_W}
      />
      <rect fill={colors.stroke} height={16} rx={4} width={26} x={CARD_W - 34} y={8} />
      <text
        fill="#ffffff"
        fontSize={10}
        fontWeight={700}
        pointerEvents="none"
        textAnchor="middle"
        x={CARD_W - 21}
        y={20}
      >
        {badge}
      </text>
      <text
        fill={colors.title}
        fontSize={13}
        fontWeight={700}
        pointerEvents="none"
        x={10}
        y={21}
      >
        {fitText(node.label, textWidth - 34, 13)}
      </text>
      <text fill={colors.sub} fontSize={10.5} pointerEvents="none" x={10} y={37}>
        {fitText(locationSummary(node), textWidth, 10.5)}
      </text>
      <text fill={colors.text} fontSize={10} pointerEvents="none" x={10} y={51}>
        {node.groupName
          ? fitText(`코치이 ${node.activeCoacheeCount}명 · ${node.groupName}`, textWidth, 10)
          : `코치이 ${node.activeCoacheeCount}명`}
      </text>
    </g>
  );
}

export function GenealogyTreeView({
  diagnostics,
  edges,
  filterCountryId,
  filterGenerationNumber,
  relationshipStatus,
  nodes,
  onSelectNode,
  selectedNodeId,
}: GenealogyTreeViewProps) {
  const layout = useMemo(() => computeTreeLayout(nodes, edges), [nodes, edges]);
  const { highlightedEdgeIds, highlightedNodeIds } = useMemo(
    () => buildHighlightedPath(selectedNodeId, edges),
    [edges, selectedNodeId],
  );
  const hasActiveFilter = Boolean(filterCountryId) || filterGenerationNumber !== null;
  const mismatchWarnings = diagnostics.generationMismatchWarnings;
  const visibleMismatchWarnings = mismatchWarnings.slice(0, 5);
  const hiddenMismatchCount = Math.max(0, mismatchWarnings.length - visibleMismatchWarnings.length);
  const isNonActiveStatus = relationshipStatus ? relationshipStatus !== "active" : false;
  const generationCounts = GENERATIONS.map((generation) => ({
    generation,
    count: nodes.filter((node) =>
      generation === 4
        ? (node.generationNumber ?? 0) >= 4
        : node.generationNumber === generation,
    ).length,
  }));
  const unknownCount = nodes.filter((node) => node.generationNumber === null).length;
  const hasG5Plus = nodes.some((node) => (node.generationNumber ?? 0) >= 5);

  return (
    <div className="space-y-4">
      {(diagnostics.circularRelationships.length > 0 ||
        diagnostics.generationMismatchWarnings.length > 0) && (
        <div className="space-y-2">
          {diagnostics.circularRelationships.length > 0 && (
            <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              순환 관계가 감지되었습니다. 배정 관계를 확인하세요.
            </div>
          )}
          {mismatchWarnings.length > 0 && (
            <div className="rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">
                    세대 불일치 {mismatchWarnings.length}건이 있습니다.
                  </p>
                  <p className="mt-1 text-xs leading-5 text-amber-800">
                    코치 세대 + 1이 코치이 세대와 맞지 않는 관계입니다.
                    {isNonActiveStatus
                      ? ` 현재 선택한 관계 상태(${statusLabel(relationshipStatus)}) 기준으로 확인했습니다.`
                      : null}
                  </p>
                </div>
                <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
                  세대 배정 관리에서 수동 확인
                </span>
              </div>
              <ul className="mt-3 space-y-2">
                {visibleMismatchWarnings.map((warning) => (
                  <li
                    className="rounded-control border border-amber-200 bg-surface-card/70 px-3 py-2 text-xs leading-5 text-amber-950"
                    key={warning.relationshipId}
                  >
                    <span className="font-semibold">
                      {warning.coachLabel || "확인 필요"}
                    </span>
                    <span> {generationLabel(warning.coachGenerationNumber)} → </span>
                    <span className="font-semibold">
                      {warning.coacheeLabel || "확인 필요"}
                    </span>
                    <span> {generationLabel(warning.coacheeGenerationNumber)}</span>
                    <span className="ml-2 text-amber-800">
                      기대 세대: {generationLabel(warning.expectedCoacheeGenerationNumber)}
                    </span>
                  </li>
                ))}
              </ul>
              {hiddenMismatchCount > 0 ? (
                <p className="mt-2 text-xs text-amber-800">
                  외 {hiddenMismatchCount}건은 세대 배정 관리에서 함께 확인하세요.
                </p>
              ) : null}
              <p className="mt-3 text-xs leading-5 text-amber-800">
                자동 수정하지 않고, 세대 배정 관리에서 관계와 세대 값을 확인한 뒤
                필요한 경우 수동으로 조정하세요.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
        {generationCounts
          .filter((item) => item.count > 0)
          .map((item) => (
            <span className="inline-flex items-center gap-1" key={item.generation}>
              <i
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: GEN_COLORS[item.generation].stroke }}
              />
              {item.generation === 4 && hasG5Plus ? "G4 이상" : `G${item.generation}`}{" "}
              {item.count}명
            </span>
          ))}
        {unknownCount > 0 ? (
          <span className="inline-flex items-center gap-1">
            <i
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: UNKNOWN_COLORS.stroke }}
            />
            미지정 {unknownCount}명
          </span>
        ) : null}
        <span className="ml-auto text-ink-faint">
          선 = 코칭 관계 · 칸에 마우스를 올리면 전체 정보 · 넓으면 옆으로 스크롤
        </span>
      </div>

      <div className="genealogy-tree-svg-shell overflow-x-auto rounded-md border border-line-base bg-white">
        <svg
          aria-label="조직도형 세대별 코칭 계보도"
          className="genealogy-tree-svg mx-auto block"
          height={layout.height}
          role="img"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
        >
          <g fill="none">
            {edges.map((edge) => {
              const source = layout.boxes.get(edge.source);
              const target = layout.boxes.get(edge.target);

              if (!source || !target) {
                return null;
              }

              const isHighlighted = highlightedEdgeIds.has(edge.id);
              const dimmed =
                hasActiveFilter &&
                (!nodeMatchesFilters({ filterCountryId, filterGenerationNumber, node: source.node }) ||
                  !nodeMatchesFilters({ filterCountryId, filterGenerationNumber, node: target.node }));
              const active = edge.status === "active";
              const isTreeEdge = target.parentId === source.node.id;
              const opacity = isHighlighted ? 1 : dimmed ? 0.15 : active ? 0.6 : 0.3;

              return (
                <path
                  d={edgePath(source, target)}
                  key={edge.id}
                  opacity={opacity}
                  stroke={colorsFor(source.node.generationNumber).stroke}
                  strokeDasharray={active && isTreeEdge ? undefined : "4 3"}
                  strokeLinejoin="round"
                  strokeWidth={isHighlighted ? 2.4 : 1.3}
                />
              );
            })}
          </g>

          <g>
            {Array.from(layout.boxes.values()).map((box) => {
              const selected = box.node.id === selectedNodeId;
              const highlighted = highlightedNodeIds.has(box.node.id);
              const dimmed =
                hasActiveFilter &&
                !nodeMatchesFilters({
                  filterCountryId,
                  filterGenerationNumber,
                  node: box.node,
                }) &&
                !highlighted;

              return (
                <TreeCard
                  box={box}
                  dimmed={dimmed}
                  highlighted={highlighted}
                  key={box.node.id}
                  onSelectNode={onSelectNode}
                  selected={selected}
                />
              );
            })}
          </g>
        </svg>
      </div>
    </div>
  );
}
