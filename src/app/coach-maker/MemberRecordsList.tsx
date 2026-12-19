"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";

/** 관심 필요: 기록 있음 + 현재 월까지 50% 미만 / 미입력: 기록 없음 / 정상: 그 밖 (전체 목실기 현황 개요와 같은 기준) */
export type MemberRecordCareStatus = "attention" | "missing" | "ok";

export type MemberRecordItem = {
  affiliation: string;
  careStatus: MemberRecordCareStatus;
  email: string | null;
  name: string;
  planId: string;
  upToCurrentRate: number;
};

type FilterId = "all" | MemberRecordCareStatus;

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: "all", label: "전체" },
  { id: "attention", label: "관심 필요" },
  { id: "missing", label: "미입력" },
  { id: "ok", label: "정상" },
];

const STATUS_BADGE: Record<MemberRecordCareStatus, { className: string; label: string }> = {
  attention: {
    className: "border-amber-200 bg-amber-50 text-amber-800",
    label: "관심 필요",
  },
  missing: {
    className: "border-line-base bg-surface-sunken text-ink-muted",
    label: "미입력",
  },
  ok: {
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
    label: "정상",
  },
};

export function MemberRecordsList({
  items,
  year,
}: {
  items: MemberRecordItem[];
  year: number;
}) {
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const searchId = useId();

  const counts = useMemo(() => {
    const next: Record<FilterId, number> = { all: items.length, attention: 0, missing: 0, ok: 0 };
    for (const item of items) next[item.careStatus] += 1;
    return next;
  }, [items]);

  const visibleItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== "all" && item.careStatus !== filter) return false;
      if (!normalizedQuery) return true;
      return [item.name, item.email ?? "", item.affiliation]
        .some((value) => value.toLowerCase().includes(normalizedQuery));
    });
  }, [filter, items, query]);

  return (
    <div className="mt-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div aria-label="상태로 거르기" className="flex flex-wrap gap-2" role="group">
          {FILTERS.map((option) => {
            const isActive = option.id === filter;
            return (
              <button
                aria-pressed={isActive}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
                  isActive
                    ? "border-navy-900 bg-navy-900 text-white"
                    : "border-line-base bg-surface-card text-ink-base hover:bg-surface-sunken"
                }`}
                key={option.id}
                onClick={() => setFilter(option.id)}
                type="button"
              >
                {option.label}
                <span className={isActive ? "text-white/80" : "text-ink-faint"}>{counts[option.id]}</span>
              </button>
            );
          })}
        </div>
        <div className="w-full lg:w-72">
          <label className="sr-only" htmlFor={searchId}>
            코치이 검색
          </label>
          <input
            className="min-h-10 w-full rounded-control border border-line-base bg-surface-card px-3 py-2 text-sm text-ink-base placeholder:text-ink-faint focus:border-navy-900 focus:outline-none"
            id={searchId}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="이름·이메일·소속으로 찾기"
            type="search"
            value={query}
          />
        </div>
      </div>

      <p aria-live="polite" className="mt-3 text-xs text-ink-faint">
        {visibleItems.length === items.length
          ? `${items.length}명 모두 표시`
          : `${items.length}명 중 ${visibleItems.length}명 표시`}
      </p>

      {visibleItems.length === 0 ? (
        <div className="mt-3 rounded-md border border-line-base bg-surface-app px-4 py-5 text-center text-sm text-ink-faint">
          <p>조건에 맞는 코치이가 없습니다.</p>
          <button
            className="mt-3 inline-flex min-h-10 items-center rounded-md border border-line-base bg-surface-card px-3 py-1.5 text-sm font-medium text-ink-base hover:bg-surface-sunken"
            onClick={() => {
              setFilter("all");
              setQuery("");
            }}
            type="button"
          >
            조건 지우기
          </button>
        </div>
      ) : (
        <ul className="mt-3 grid max-h-[28rem] gap-3 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
          {visibleItems.map((item) => {
            const badge = STATUS_BADGE[item.careStatus];
            return (
              <li
                className="flex items-center justify-between gap-3 rounded-control border border-line-soft bg-surface-app px-3 py-3"
                key={item.planId}
              >
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate font-semibold text-ink-strong">{item.name}</p>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${badge.className}`}
                    >
                      {item.careStatus === "missing"
                        ? badge.label
                        : `${item.upToCurrentRate.toFixed(1)}%`}
                    </span>
                  </div>
                  {item.email ? (
                    <p className="truncate text-xs text-ink-faint">{item.email}</p>
                  ) : null}
                  <p className="mt-1 truncate text-xs text-ink-muted">{item.affiliation}</p>
                </div>
                <Link
                  aria-label={`${item.name} 목실기 기록 보기`}
                  className="inline-flex shrink-0 rounded-control border border-line-base bg-surface-card px-3 py-1.5 text-sm font-medium text-ink-base hover:bg-surface-sunken"
                  href={`/coach-maker/moksilgi-progress/${encodeURIComponent(item.planId)}?year=${year}`}
                >
                  기록 보기
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
