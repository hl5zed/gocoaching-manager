"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

const COACH_MAKER_DASHBOARD_TABS = ["coachees", "coaches", "moksilgi", "memos"] as const;

export type CoachMakerDashboardTabId = (typeof COACH_MAKER_DASHBOARD_TABS)[number];

function parseCoachMakerDashboardTab(value: string | null | undefined): CoachMakerDashboardTabId {
  return COACH_MAKER_DASHBOARD_TABS.find((tab) => tab === value) ?? "coachees";
}

export type CoachMakerDashboardTab = {
  /** 탭 이름 옆에 작게 보여 줄 숫자(선택) */
  count?: number;
  /** 이 탭 안에 있는 요소 id. 같은 화면의 #id 링크를 누르면 이 탭을 열고 그 요소로 내려간다. */
  anchorIds?: string[];
  content: ReactNode;
  id: CoachMakerDashboardTabId;
  label: string;
};

/** 관리 액션 메모 요약 칸의 '메모 처리' 버튼이 보내는 신호(ActionMemoDrafts와 같은 이름) */
const OPEN_ACTION_MEMOS_EVENT = "coach-maker:open-action-memos";

function readTabFromUrl(): CoachMakerDashboardTabId {
  return parseCoachMakerDashboardTab(new URLSearchParams(window.location.search).get("tab"));
}

/**
 * 코치메이커 대시보드 아래쪽 탭.
 * - 모든 탭 내용은 처음부터 그려 두고 고른 탭만 보인다(메모 목록 등 화면 상태 유지).
 * - 고른 탭은 주소의 ?tab= 에 남긴다. 서버를 다시 부르지 않고 주소만 바꾼다.
 */
export function DashboardTabs({
  initialTab,
  tabs,
}: {
  initialTab: CoachMakerDashboardTabId;
  tabs: CoachMakerDashboardTab[];
}) {
  const [activeTab, setActiveTab] = useState<CoachMakerDashboardTabId>(initialTab);
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);
  const tabBarRef = useRef<HTMLDivElement>(null);
  const tabButtonRefs = useRef<Map<CoachMakerDashboardTabId, HTMLButtonElement>>(new Map());

  const selectTab = useCallback((tabId: CoachMakerDashboardTabId, scrollToId?: string) => {
    setActiveTab(tabId);
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") !== tabId) {
      url.searchParams.set("tab", tabId);
      url.hash = "";
      window.history.pushState(window.history.state, "", url);
    }
    if (scrollToId) {
      setPendingScrollId(scrollToId);
    }
  }, []);

  // 탭을 바꾼 뒤(그려진 뒤) 원하는 영역으로 내려간다. 위에 붙은 탭 줄에 가리지 않게 그 높이만큼 덜 내려간다.
  useEffect(() => {
    if (!pendingScrollId) return;
    const target = document.getElementById(pendingScrollId);
    if (target) {
      // 내려간 뒤 탭 줄이 붙는 자리(top 값) + 탭 줄 높이
      const tabBar = tabBarRef.current;
      const barOffset = tabBar
        ? (Number.parseFloat(window.getComputedStyle(tabBar).top) || 0) + tabBar.offsetHeight + 8
        : 0;
      window.scrollTo({
        behavior: "smooth",
        top: target.getBoundingClientRect().top + window.scrollY - barOffset,
      });
    }
    setPendingScrollId(null);
  }, [activeTab, pendingScrollId]);

  useEffect(() => {
    function tabForAnchor(id: string) {
      return tabs.find((tab) => tab.id === id || tab.anchorIds?.includes(id))?.id ?? null;
    }

    // 뒤로/앞으로 가기
    function handlePopState() {
      setActiveTab(readTabFromUrl());
    }

    // 같은 화면 안의 #id 링크(바로가기, 오늘 할 일 버튼).
    // Next Link가 먼저 클릭을 처리하지 않도록 capture 단계에서 받아 막는다.
    function handleDocumentClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href^='#']");
      if (!anchor) return;
      const id = anchor.getAttribute("href")?.slice(1) ?? "";
      const tabId = id ? tabForAnchor(id) : null;
      if (!tabId) return;
      event.preventDefault();
      event.stopPropagation();
      selectTab(tabId, id);
    }

    // ActionMemoDrafts도 이 신호를 받고 setTimeout(0)으로 맨 위까지 스크롤한다.
    // 그 뒤에 탭 줄 높이를 뺀 위치로 다시 맞춘다.
    function handleOpenActionMemos() {
      selectTab("memos");
      window.setTimeout(() => setPendingScrollId("action-memos"), 50);
    }

    // 주소에 #id 가 붙어 들어온 경우
    const initialHash = window.location.hash.slice(1);
    const hashTab = initialHash ? tabForAnchor(initialHash) : null;
    if (hashTab) {
      setActiveTab(hashTab);
      setPendingScrollId(initialHash);
    }

    window.addEventListener("popstate", handlePopState);
    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener(OPEN_ACTION_MEMOS_EVENT, handleOpenActionMemos);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener(OPEN_ACTION_MEMOS_EVENT, handleOpenActionMemos);
    };
  }, [selectTab, tabs]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    selectTab(nextTab.id);
    tabButtonRefs.current.get(nextTab.id)?.focus();
  }

  return (
    <div className="mt-8" id="dashboard-tabs">
      {/* 화면 맨 위 머리글(sticky, 높이 --shell-topbar-height) 바로 아래에 붙인다 */}
      <div
        className="sticky top-[var(--shell-topbar-height)] z-10 -mx-1 overflow-x-auto bg-surface-app px-1 pt-1"
        ref={tabBarRef}
      >
        <div
          aria-label="대시보드 보기"
          className="flex min-w-max gap-1 border-b border-line-base"
          role="tablist"
        >
          {tabs.map((tab, index) => {
            const isActive = tab.id === activeTab;
            return (
              <button
                aria-controls={`dashboard-panel-${tab.id}`}
                aria-selected={isActive}
                className={`-mb-px inline-flex min-h-11 items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2 text-sm font-semibold transition ${
                  isActive
                    ? "border-navy-900 text-ink-strong"
                    : "border-transparent text-ink-muted hover:border-line-base hover:text-ink-base"
                }`}
                id={`dashboard-tab-${tab.id}`}
                key={tab.id}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                ref={(element) => {
                  if (element) {
                    tabButtonRefs.current.set(tab.id, element);
                  } else {
                    tabButtonRefs.current.delete(tab.id);
                  }
                }}
                role="tab"
                tabIndex={isActive ? 0 : -1}
                type="button"
              >
                {tab.label}
                {typeof tab.count === "number" ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      isActive ? "bg-navy-900 text-white" : "bg-surface-sunken text-ink-muted"
                    }`}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {tabs.map((tab) => (
        <div
          aria-labelledby={`dashboard-tab-${tab.id}`}
          hidden={tab.id !== activeTab}
          id={`dashboard-panel-${tab.id}`}
          key={tab.id}
          role="tabpanel"
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
