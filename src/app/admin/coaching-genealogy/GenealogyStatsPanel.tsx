import Link from "next/link";
import { getRoleLabel, getStatusLabel } from "@/lib/ui/labels";
import type {
  CoachingGenealogyData,
  GenealogyNode,
} from "@/lib/api/admin/coaching-genealogy";
import { getGenerationColor } from "./GenealogyMapPrintReport";

// 계보 트리 탭 오른쪽 칸: 선택 회원 + 확인 필요.
// 전체 숫자·세대 분포는 위쪽 요약 띠에, 국가·교회 현황은 지역 현황 탭에 있다.

type GenealogyStatsPanelProps = {
  data: CoachingGenealogyData;
  selectedNode: GenealogyNode | null;
  /** 확인 필요 목록에서 회원을 누르면 선택한다. */
  onSelectNode?: (nodeId: string) => void;
};

function displayValue(value: string | null) {
  return value && value.trim().length > 0 ? value : "미지정";
}

function countryLabel(node: GenealogyNode) {
  if (!node.countryName) {
    return "미지정";
  }

  return node.countryCode
    ? `${node.countryName} (${node.countryCode})`
    : node.countryName;
}

function DetailRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line-soft py-1.5 text-sm last:border-b-0">
      <span className="flex-none text-ink-faint">{label}</span>
      <span className="min-w-0 break-words text-right font-medium text-ink-strong">{value}</span>
    </div>
  );
}

type CheckItem = { key: string; nodeId: string | null; text: string };

function getCheckItems(data: CoachingGenealogyData): CheckItem[] {
  const { diagnostics } = data;
  const labelOf = (id: string) =>
    data.nodes.find((node) => node.id === id)?.label ?? "알 수 없는 회원";
  return [
    ...diagnostics.missingGenerationProfiles.map((profile) => ({
      key: `missing-${profile.profileId}`,
      nodeId: profile.profileId,
      text: `${profile.label} · 세대 미지정`,
    })),
    ...diagnostics.generationMismatchWarnings.map((warning) => ({
      key: `mismatch-${warning.relationshipId}`,
      nodeId: warning.coacheeProfileId,
      text: `${warning.coacheeLabel} · G${warning.coacheeGenerationNumber}인데 코치 ${warning.coachLabel}(G${warning.coachGenerationNumber}) 아래라 G${warning.expectedCoacheeGenerationNumber}이어야 함`,
    })),
    ...diagnostics.circularRelationships.map((warning) => ({
      key: `cycle-${warning.relationshipId}`,
      nodeId: warning.target,
      text: `${labelOf(warning.source)} → ${labelOf(warning.target)} · 순환 관계(서로 코치)`,
    })),
  ];
}

export function GenealogyStatsPanel({
  data,
  onSelectNode,
  selectedNode,
}: GenealogyStatsPanelProps) {
  const nodeById = new Map(data.nodes.map((node) => [node.id, node]));
  const coachNames = selectedNode
    ? Array.from(
        new Set(
          data.edges
            .filter((edge) => edge.target === selectedNode.id)
            .map((edge) => nodeById.get(edge.source)?.label)
            .filter((label): label is string => Boolean(label)),
        ),
      )
    : [];
  const checkItems = getCheckItems(data);

  return (
    <aside className="space-y-4 xl:sticky xl:top-4">
      <section className="rounded-card border border-line-base bg-surface-card p-4">
        <p className="text-xs font-medium text-ink-faint">선택 회원</p>
        {selectedNode ? (
          <>
            <p className="mt-1 break-words text-lg font-semibold text-ink-strong">
              {selectedNode.label}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              <span
                className="rounded px-1.5 text-xs font-semibold leading-5 text-white"
                style={{ backgroundColor: getGenerationColor(selectedNode.generationNumber) }}
              >
                {selectedNode.generationNumber
                  ? `${selectedNode.generationNumber}세대`
                  : "세대 미지정"}
              </span>
              {selectedNode.primaryRole ? (
                <span className="rounded bg-surface-app px-1.5 text-xs leading-5 text-ink-muted">
                  {getRoleLabel(selectedNode.primaryRole)}
                </span>
              ) : null}
              {selectedNode.ministryPosition ? (
                <span className="rounded bg-surface-app px-1.5 text-xs leading-5 text-ink-muted">
                  {selectedNode.ministryPosition}
                </span>
              ) : null}
            </div>
            <div className="mt-3">
              <DetailRow
                label="담당 코치"
                value={coachNames.length > 0 ? coachNames.join(", ") : "없음"}
              />
              <DetailRow label="코치이" value={`${selectedNode.activeCoacheeCount}명`} />
              <DetailRow label="국가" value={countryLabel(selectedNode)} />
              <DetailRow
                label="기관 및 단체"
                value={displayValue(selectedNode.organizationName)}
              />
              <DetailRow label="계보 소속" value={displayValue(selectedNode.churchName)} />
              <DetailRow label="그룹" value={displayValue(selectedNode.groupName)} />
              <DetailRow
                label="소속 교회"
                value={displayValue(selectedNode.profileChurchName)}
              />
              <DetailRow label="회원 상태" value={getStatusLabel(selectedNode.status)} />
            </div>
            <Link
              className="mt-3 block rounded-md border border-line-base px-3 py-2 text-center text-sm font-medium text-ink-base hover:bg-surface-app"
              href="/admin/coaching-genealogy?view=assign"
            >
              배정 관리로 이동
            </Link>
          </>
        ) : (
          <p className="mt-2 rounded-md bg-surface-app p-3 text-sm text-ink-muted">
            명단에서 회원 이름을 누르면 담당 코치, 소속, 상태가 여기에 표시됩니다.
          </p>
        )}
      </section>

      {checkItems.length > 0 ? (
        <section className="rounded-card border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <p className="text-sm font-semibold">확인 필요 {checkItems.length}건</p>
          <ul className="mt-2 space-y-1 text-sm">
            {checkItems.map((item) => (
              <li key={item.key}>
                {onSelectNode && item.nodeId && nodeById.has(item.nodeId) ? (
                  <button
                    className="text-left underline decoration-amber-300 underline-offset-2 hover:decoration-amber-700"
                    onClick={() => item.nodeId && onSelectNode(item.nodeId)}
                    type="button"
                  >
                    {item.text}
                  </button>
                ) : (
                  item.text
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-amber-800">
            배정 관리에서 세대를 고치면 계보에 정확히 표시됩니다.
          </p>
        </section>
      ) : null}

      <p className="px-1 text-xs text-ink-faint">
        국가별·교회별 현황은{" "}
        <Link className="underline underline-offset-2" href="/admin/coaching-genealogy?view=map">
          지역 현황
        </Link>{" "}
        탭에서 볼 수 있습니다. 계보 소속 = 그룹이 속한 교회, 소속 교회 = 회원 본인 소속 교회.
      </p>
    </aside>
  );
}
