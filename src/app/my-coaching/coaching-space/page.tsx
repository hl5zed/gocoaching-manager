import Link from "next/link";
import type { ReactNode } from "react";
import { CoachingSpaceView } from "@/components/coaching/CoachingSpaceView";
import { getCoachingSpaceForCoachee } from "@/lib/api/coaching-space";
import { requireCoacheePageProfile } from "@/lib/api/my-coaching/coachee-page-auth";
import { getStatusLabel } from "@/lib/ui/labels";

const PAGE_PATH = "/my-coaching/coaching-space";

function PageShell({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-surface-app px-4 py-8 text-ink-strong sm:px-6 sm:py-10">
      <section className="mx-auto w-full max-w-5xl">
        <p className="text-sm font-medium uppercase tracking-wide text-ink-faint">
          나의 코칭
        </p>
        <h1 className="mt-3 text-3xl font-semibold">1:1 코칭 공간</h1>
        <p className="mt-3 max-w-3xl text-ink-muted">
          코치와 함께 보는 공간입니다. 나의 목표, 목실기, 주간 기록, 코치의 피드백과
          내가 공유하기로 선택한 성찰 기록이 모여 있습니다.
        </p>
        <div className="mt-8">{children}</div>
      </section>
    </main>
  );
}

export default async function MyCoachingSpacePage({
  searchParams,
}: {
  searchParams: Promise<{ relationship?: string | string[] }>;
}) {
  const auth = await requireCoacheePageProfile(PAGE_PATH);

  if (!auth.ok) {
    return (
      <PageShell>
        <div className="rounded-control border border-line-base bg-surface-card p-4 text-ink-muted">
          {auth.reason === "no_profile"
            ? "아직 프로필이 생성되지 않았습니다. 초대를 받으셨다면 먼저 초대를 수락해 주세요."
            : "지금 코칭 공간을 불러올 수 없습니다."}
        </div>
      </PageShell>
    );
  }

  const resolvedSearchParams = await searchParams;
  const relationshipId =
    typeof resolvedSearchParams.relationship === "string"
      ? resolvedSearchParams.relationship
      : null;
  const result = await getCoachingSpaceForCoachee({
    coacheeProfileId: auth.profile.id,
    relationshipId,
  });

  if (!result.ok) {
    return (
      <PageShell>
        <div className="rounded-control border border-red-200 bg-red-50 p-4 text-red-800">
          지금 코칭 공간을 불러올 수 없습니다.
        </div>
      </PageShell>
    );
  }

  if (!result.space) {
    return (
      <PageShell>
        <div className="rounded-card border border-line-base bg-surface-card p-6">
          <p className="text-ink-base">아직 연결된 코치가 없습니다.</p>
          <p className="mt-2 text-sm text-ink-muted">
            코칭 관계가 만들어지면 이곳에서 코치와 함께 기록을 볼 수 있습니다.
          </p>
          <Link className="mt-4 inline-block text-sm font-medium text-brand-600 underline" href="/my-coaching">
            나의 코칭으로 돌아가기
          </Link>
        </div>
      </PageShell>
    );
  }

  const selectedId = result.space.relationship.id;

  return (
    <PageShell>
      {result.options.length > 1 ? (
        <nav aria-label="코치 선택" className="mb-6 flex flex-wrap gap-2">
          {result.options.map((option) => {
            const selected = option.id === selectedId;

            return (
              <Link
                aria-current={selected ? "page" : undefined}
                className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
                  selected
                    ? "border-brand-600 bg-brand-600 text-white"
                    : "border-line-base bg-surface-card text-ink-base"
                }`}
                href={`${PAGE_PATH}?relationship=${option.id}`}
                key={option.id}
              >
                {option.coachName} 코치
                {option.status !== "active" ? ` · ${getStatusLabel(option.status)}` : ""}
              </Link>
            );
          })}
        </nav>
      ) : null}

      <CoachingSpaceView space={result.space} />

      <div className="mt-6">
        <Link className="text-sm font-medium text-brand-600 underline" href="/my-coaching">
          나의 코칭으로 돌아가기
        </Link>
      </div>
    </PageShell>
  );
}
