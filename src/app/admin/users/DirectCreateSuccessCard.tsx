"use client";

import { useEffect, useState } from "react";

// 직접 회원 등록 직전에 패널이 sessionStorage 에 잠깐 보관하는 값.
// 등록 후 완료 카드에서 한 번 보여 주고 바로 지운다. URL 에는 넣지 않는다.
export const DIRECT_CREATE_PENDING_KEY = "gc.admin.directCreate.pending";

export type DirectCreatePendingInfo = {
  full_name: string;
  email: string;
  temporary_password: string;
};

type CompletedInfo = {
  fullName: string;
  email: string;
  temporaryPassword: string | null;
};

function isPendingInfo(value: unknown): value is DirectCreatePendingInfo {
  if (!value || typeof value !== "object") {
    return false;
  }

  const record = value as Record<string, unknown>;

  return (
    typeof record.full_name === "string" &&
    typeof record.email === "string" &&
    typeof record.temporary_password === "string"
  );
}

// 저장소에서 꺼낸 값을 이 페이지 로드 동안 기억한다.
// 개발 모드(StrictMode)에서는 effect 가 두 번 실행되는데, 첫 실행이 저장소를
// 비운 뒤 두 번째 실행이 빈 값을 읽어 비밀번호가 사라지는 것을 막는다.
let consumedPendingInfo: DirectCreatePendingInfo | null = null;

function readPendingInfo(): DirectCreatePendingInfo | null {
  try {
    const raw = window.sessionStorage.getItem(DIRECT_CREATE_PENDING_KEY);
    window.sessionStorage.removeItem(DIRECT_CREATE_PENDING_KEY);

    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      consumedPendingInfo = isPendingInfo(parsed) ? parsed : null;
    }
  } catch {
    // 저장소를 읽지 못하면 이전에 꺼낸 값(있다면)을 그대로 쓴다.
  }

  return consumedPendingInfo;
}

function forgetPendingInfo() {
  consumedPendingInfo = null;
}

function buildGuideText(info: CompletedInfo) {
  const lines = [
    "GO Coaching 로그인 안내입니다.",
    "",
    `로그인 주소: ${window.location.origin}/login`,
    `아이디: ${info.email}`,
  ];

  if (info.temporaryPassword) {
    lines.push(`임시 비밀번호: ${info.temporaryPassword}`);
  } else {
    lines.push("임시 비밀번호: (관리자가 따로 알려 드립니다)");
  }

  lines.push("", "처음 로그인하신 후에는 비밀번호를 꼭 변경해 주세요.");

  return lines.join("\n");
}

export function DirectCreateSuccessCard({
  onCreateAnother,
}: {
  onCreateAnother: () => void;
}) {
  const [info, setInfo] = useState<CompletedInfo | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    if (params.get("created") !== "1") {
      // 실패로 돌아온 경우 등 보관값이 남아 있으면 지운다.
      readPendingInfo();
      forgetPendingInfo();
      return;
    }

    const createdEmail = (params.get("created_email") ?? "").trim();
    const pending = readPendingInfo();
    const pendingMatches =
      pending !== null &&
      createdEmail.length > 0 &&
      pending.email.trim().toLowerCase() === createdEmail.toLowerCase();

    if (!createdEmail && !pending) {
      return;
    }

    // 브라우저 저장소는 마운트 후에만 읽을 수 있어 effect 안에서 한 번 반영한다.
    setInfo({
      fullName: pendingMatches ? pending.full_name : "",
      email: createdEmail || pending?.email || "",
      temporaryPassword: pendingMatches ? pending.temporary_password : null,
    });
  }, []);

  if (!info) {
    return null;
  }

  const guideText = buildGuideText(info);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(guideText);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <section
      aria-live="polite"
      className="mt-6 rounded-md border border-emerald-200 bg-emerald-50 p-5 text-emerald-900"
    >
      <h2 className="text-lg font-semibold">
        ✓ {info.fullName ? `${info.fullName} 님을` : "회원을"} 등록했습니다
      </h2>
      <p className="mt-1 text-sm">
        아래 안내문을 복사해 회원에게 보내 주세요. 임시 비밀번호는 이 화면을
        벗어나면 다시 볼 수 없습니다.
      </p>

      <textarea
        aria-label="회원에게 보낼 로그인 안내문"
        className="mt-3 min-h-36 w-full rounded-control border border-emerald-200 bg-white p-3 font-sans text-sm leading-6 text-ink-base"
        readOnly
        value={guideText}
      />

      {!info.temporaryPassword ? (
        <p className="mt-2 text-xs text-emerald-800">
          임시 비밀번호를 불러오지 못했습니다. 등록할 때 입력한 비밀번호를 직접
          알려 주세요.
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          className="rounded-control bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          onClick={handleCopy}
          type="button"
        >
          안내문 복사
        </button>
        <button
          className="rounded-control border border-emerald-300 bg-white px-4 py-2 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
          onClick={() => {
            forgetPendingInfo();
            setInfo(null);
            onCreateAnother();
          }}
          type="button"
        >
          다른 회원 등록
        </button>
        <button
          className="rounded-control px-3 py-2 text-sm font-medium text-emerald-900 underline-offset-2 hover:underline"
          onClick={() => {
            forgetPendingInfo();
            setInfo(null);
          }}
          type="button"
        >
          닫기
        </button>
        {copyState === "copied" ? (
          <span className="text-sm">복사했습니다.</span>
        ) : null}
        {copyState === "failed" ? (
          <span className="text-sm">
            복사하지 못했습니다. 위 안내문을 직접 선택해 복사해 주세요.
          </span>
        ) : null}
      </div>
    </section>
  );
}
