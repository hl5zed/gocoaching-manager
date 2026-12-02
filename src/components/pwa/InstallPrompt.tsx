"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { isProtectedPageRoute } from "@/lib/auth/route-access";
import { useI18n } from "@/lib/i18n/useI18n";

/**
 * 홈 화면 추가(PWA 설치) 유도 배너.
 * - Android(Chrome/삼성 인터넷): beforeinstallprompt 이벤트를 받으면 [설치] 버튼으로 설치 창을 띄운다.
 *   이벤트가 오지 않으면 브라우저 메뉴 안내 문구를 보여준다.
 * - iOS: 프로그램 설치 API가 없으므로 "공유 → 홈 화면에 추가" 안내만 보여준다.
 * - 카카오톡 등 인앱 브라우저: 설치가 불가하므로 외부 브라우저로 열도록 안내한다.
 * - 노트북/데스크톱: Chromium 계열(Chrome·Edge·웨일)은 설치 아이콘 안내 또는 [설치] 버튼,
 *   macOS Safari는 'Dock에 추가' 안내를 보여준다. Firefox는 설치 미지원이라 표시하지 않는다.
 * - 이미 앱으로 실행 중이거나, 닫은 지 14일이 지나지 않았으면 표시하지 않는다.
 * - 루트 레이아웃에서 렌더되며, 로그인 후 화면(isProtectedPageRoute)에서만 표시한다.
 * - 화면 하단에 고정된 카드로 표시한다. /my-coaching 하위는 하단 탭바 위로 올리고,
 *   자체 하단 고정 저장바가 있는 목실기 작성 화면에서는 표시하지 않는다.
 * 인증/데이터 로직과 무관한 순수 UI 컴포넌트다(경로 판정은 표시 여부에만 사용).
 */

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type InstallMode =
  | "native"
  | "ios"
  | "android-manual"
  | "in-app"
  | "desktop-chromium"
  | "desktop-safari";

const DISMISS_STORAGE_KEY = "gocoaching.pwaInstallDismissedAt";
const DISMISS_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
// 자체 하단 고정 바가 있어 배너와 겹치는 화면
const HIDDEN_PATHS = ["/my-coaching/moksilgi"];

function hasCoacheeBottomTabs(pathname: string) {
  return pathname === "/my-coaching" || pathname.startsWith("/my-coaching/");
}

function isStandaloneDisplay() {
  if (window.matchMedia("(display-mode: standalone)").matches) {
    return true;
  }

  const iosNavigator = window.navigator as Navigator & { standalone?: boolean };
  return iosNavigator.standalone === true;
}

function isRecentlyDismissed() {
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    const dismissedAt = raw ? Number(raw) : NaN;
    return Number.isFinite(dismissedAt) && Date.now() - dismissedAt < DISMISS_DURATION_MS;
  } catch {
    return false;
  }
}

function rememberDismissal() {
  try {
    window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
  } catch {
    // 저장소 접근이 막혀 있으면 이번 화면에서만 숨긴다.
  }
}

function detectPlatform() {
  const ua = window.navigator.userAgent;
  const isIpadOs =
    ua.includes("Macintosh") && window.navigator.maxTouchPoints > 1;
  const isIos = /iPhone|iPad|iPod/i.test(ua) || isIpadOs;
  const isAndroid = /Android/i.test(ua);
  const isInApp = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(ua);
  const isDesktop = !isIos && !isAndroid && !/Mobi/i.test(ua);
  // Chrome·Edge·웨일 등 Chromium 계열은 주소창/메뉴에서 앱 설치를 지원한다. Firefox는 미지원.
  const isDesktopChromium =
    isDesktop && /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\//.test(ua);
  // macOS Safari 17+는 '파일 → Dock에 추가'로 설치한다.
  const isDesktopSafari =
    isDesktop &&
    ua.includes("Macintosh") &&
    /Safari\//.test(ua) &&
    !/Chrome\/|Chromium\/|Edg\/|Firefox\//.test(ua);

  return {
    isAndroid,
    isDesktop,
    isDesktopChromium,
    isDesktopSafari,
    isInApp,
    isIos,
  };
}

export function InstallPrompt() {
  const { t } = useI18n();
  const pathname = usePathname();
  const [mode, setMode] = useState<InstallMode | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (isStandaloneDisplay() || isRecentlyDismissed()) {
      return;
    }

    const platform = detectPlatform();
    setIsDesktop(platform.isDesktop);

    if (platform.isInApp && (platform.isAndroid || platform.isIos)) {
      setMode("in-app");
    } else if (platform.isIos) {
      setMode("ios");
    } else if (platform.isAndroid) {
      setMode("android-manual");
    } else if (platform.isDesktopChromium) {
      setMode("desktop-chromium");
    } else if (platform.isDesktopSafari) {
      setMode("desktop-safari");
    }

    function handleBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setMode("native");
    }

    function handleAppInstalled() {
      setDeferredPrompt(null);
      setMode(null);
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  if (
    !mode ||
    !pathname ||
    !isProtectedPageRoute(pathname) ||
    HIDDEN_PATHS.includes(pathname)
  ) {
    return null;
  }

  const bottomOffsetClass = hasCoacheeBottomTabs(pathname)
    ? "bottom-[calc(68px+env(safe-area-inset-bottom))]"
    : "bottom-[calc(12px+env(safe-area-inset-bottom))]";

  function handleDismiss() {
    rememberDismissal();
    setMode(null);
  }

  async function handleInstall() {
    if (!deferredPrompt) {
      return;
    }

    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    setDeferredPrompt(null);

    if (choice.outcome === "accepted") {
      setMode(null);
    } else {
      handleDismiss();
    }
  }

  const guideText =
    mode === "ios"
      ? t(
          "pwa.iosGuide",
          "Safari 하단의 공유 버튼(□↑)을 누른 뒤 '홈 화면에 추가'를 선택하세요.",
        )
      : mode === "android-manual"
        ? t(
            "pwa.androidGuide",
            "브라우저 메뉴(⋮)에서 '홈 화면에 추가' 또는 '앱 설치'를 선택하세요.",
          )
        : mode === "in-app"
          ? t(
              "pwa.inAppGuide",
              "카카오톡 등 앱 안의 브라우저에서는 설치할 수 없습니다. 메뉴에서 '다른 브라우저로 열기'를 선택한 뒤 설치하세요.",
            )
          : mode === "desktop-chromium"
            ? t(
                "pwa.desktopChromiumGuide",
                "주소창 오른쪽의 설치 아이콘(⊕)을 누르거나, 브라우저 메뉴(⋮ 또는 …)에서 '앱 설치'를 선택하세요.",
              )
            : mode === "desktop-safari"
              ? t(
                  "pwa.desktopSafariGuide",
                  "Safari 메뉴 막대에서 '파일 → Dock에 추가'를 선택하세요.",
                )
              : isDesktop
                ? t(
                    "pwa.desktopNativeGuide",
                    "설치하면 바탕화면이나 작업 표시줄에서 앱처럼 바로 열 수 있습니다.",
                  )
                : t(
                    "pwa.nativeGuide",
                    "홈 화면에 설치하면 앱처럼 바로 열리고 로그인 상태도 유지됩니다.",
                  );

  const titleText = isDesktop
    ? t("pwa.desktopInstallTitle", "컴퓨터에 앱 설치")
    : t("pwa.installTitle", "홈 화면에 앱 추가");

  return (
    <div
      className={`fixed inset-x-0 z-30 px-4 print:hidden lg:left-auto lg:right-6 lg:w-[26rem] lg:px-0 ${bottomOffsetClass}`}
    >
      <aside
        aria-label={titleText}
        className="mx-auto w-full max-w-md rounded-xl border border-brand-200 bg-brand-50 p-4 shadow-lg"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-ink-strong">{titleText}</p>
            <p className="mt-1 text-sm leading-6 text-ink-muted">{guideText}</p>
          </div>
          <button
            aria-label={t("pwa.dismiss", "닫기")}
            className="-m-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-card"
            onClick={handleDismiss}
            type="button"
          >
            <span aria-hidden="true" className="text-xl leading-none">
              ×
            </span>
          </button>
        </div>

        {mode === "native" ? (
          <div className="mt-3 flex gap-2">
            <Button onClick={handleInstall} size="md" variant="primary">
              {t("pwa.installButton", "설치")}
            </Button>
            <Button onClick={handleDismiss} size="md" variant="ghost">
              {t("pwa.later", "나중에")}
            </Button>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
