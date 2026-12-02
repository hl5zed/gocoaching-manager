"use client";

import { useState } from "react";
import type { KeyboardEvent } from "react";
import { ORGANIZATION_TYPES } from "@/types/database";
import type { OrganizationType } from "@/types/database";

// 회원 등록 폼 안에서 목록에 없는 지역/기관/세부 교회를 바로 추가한다.
// 이 컴포넌트는 등록 form 안에 들어가므로 form/name 속성을 쓰지 않는다(등록 값에 섞이지 않도록).

export type QuickAddKind = "region" | "organization" | "church" | "group";

export type QuickAddCreatedOption = {
  id: string;
  name: string;
  country_id: string | null;
  organization_id: string | null;
  church_id: string | null;
  is_active: boolean;
};

const KIND_LABEL: Record<QuickAddKind, string> = {
  region: "지역/도시",
  organization: "소속 기관/교회",
  church: "세부 교회",
  group: "그룹/팀/목장",
};

// 화면 표시용 라벨(서버 전용 organizations.ts의 라벨과 동일하게 유지).
const ORGANIZATION_TYPE_LABELS: Record<OrganizationType, string> = {
  denomination: "교단/교파",
  mission_body: "선교단체",
  church_network: "교회 네트워크/노회",
  local_ministry: "지역 사역",
  nonprofit: "비영리단체",
  other: "기타",
};

// 라벨 끝 글자의 받침 유무로 목적격 조사(을/를)를 고른다. 예: "목장을", "교회를"
function withObjectParticle(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) {
    return `${word}를`;
  }
  return code % 28 === 0 ? `${word}를` : `${word}을`;
}

function normalizeForCompare(value: string) {
  return value.replace(/\s+/g, "").toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

function readErrorMessage(json: unknown) {
  if (isRecord(json) && isRecord(json.error)) {
    return readString(json.error, "message");
  }

  return null;
}

function readCreatedOption(
  json: unknown,
  key: QuickAddKind,
): QuickAddCreatedOption | null {
  if (!isRecord(json) || json.ok !== true || !isRecord(json.data)) {
    return null;
  }

  const row = json.data[key];
  if (!isRecord(row)) {
    return null;
  }

  const id = readString(row, "id");
  const name = readString(row, "name");
  if (!id || !name) {
    return null;
  }

  return {
    id,
    name,
    country_id: readString(row, "country_id"),
    organization_id: readString(row, "organization_id"),
    church_id: readString(row, "church_id"),
    is_active: row.is_active === false ? false : true,
  };
}

export function AffiliationQuickAdd({
  existingNames,
  kind,
  onCreated,
  parentId,
  parentMissingMessage,
}: {
  existingNames: string[];
  kind: QuickAddKind;
  onCreated: (option: QuickAddCreatedOption) => void;
  // region/organization: 국가 ID, church: 기관 ID, group: 세부 교회 ID
  parentId: string;
  parentMissingMessage: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState("");
  const [organizationType, setOrganizationType] =
    useState<OrganizationType>("local_ministry");
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const label = KIND_LABEL[kind];
  const trimmedName = name.trim();
  const compareName = normalizeForCompare(trimmedName);
  const exactMatch = compareName
    ? existingNames.find((item) => normalizeForCompare(item) === compareName)
    : undefined;
  const similarNames = compareName
    ? existingNames
        .filter((item) => {
          const target = normalizeForCompare(item);
          return (
            target !== compareName &&
            (target.includes(compareName) || compareName.includes(target))
          );
        })
        .slice(0, 5)
    : [];

  if (!parentId) {
    return (
      <span className="text-xs leading-5 text-ink-faint">
        목록에 없는 {withObjectParticle(label)} 추가하려면 {parentMissingMessage}
      </span>
    );
  }

  async function handleCreate() {
    if (!trimmedName || exactMatch || isSaving) {
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);
    setMessage(null);

    const request =
      kind === "organization"
        ? {
            url: "/api/admin/organizations",
            body: {
              country_id: parentId,
              name: trimmedName,
              organization_type: organizationType,
            },
          }
        : {
            url: "/api/admin/affiliations",
            body:
              kind === "region"
                ? { intent: "create_region", country_id: parentId, name: trimmedName }
                : kind === "church"
                  ? { intent: "create_church", organization_id: parentId, name: trimmedName }
                  : { intent: "create_group", church_id: parentId, name: trimmedName },
          };

    try {
      const response = await fetch(request.url, {
        body: JSON.stringify(request.body),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const json: unknown = await response.json().catch(() => null);
      const created = readCreatedOption(json, kind);

      if (!response.ok || !created) {
        setErrorMessage(
          readErrorMessage(json) ?? `${withObjectParticle(label)} 추가하지 못했습니다. 다시 시도하세요.`,
        );
        return;
      }

      onCreated(created);
      setMessage(`"${created.name}"을(를) 추가하고 선택했습니다.`);
      setName("");
      setIsOpen(false);
    } catch {
      setErrorMessage(`${withObjectParticle(label)} 추가하지 못했습니다. 네트워크 상태를 확인하세요.`);
    } finally {
      setIsSaving(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // 등록 form이 제출되지 않도록 Enter를 가로채 추가 동작으로 처리한다.
    if (event.key === "Enter") {
      event.preventDefault();
      void handleCreate();
    }

    if (event.key === "Escape") {
      event.preventDefault();
      setIsOpen(false);
    }
  }

  if (!isOpen) {
    return (
      <div className="grid gap-1">
        <button
          className="w-fit text-xs font-medium text-brand-600 hover:underline"
          onClick={() => {
            setIsOpen(true);
            setMessage(null);
            setErrorMessage(null);
          }}
          type="button"
        >
          목록에 없나요? + 새로 추가
        </button>
        {message ? <span className="text-xs text-emerald-700">{message}</span> : null}
      </div>
    );
  }

  return (
    <div className="grid gap-2 rounded-md border border-dashed border-line-base bg-surface-app p-3">
      <span className="text-xs font-medium text-ink-base">새 {label} 추가</span>
      <input
        aria-label={`새 ${label} 이름`}
        autoFocus
        className="rounded-control border border-line-base bg-surface-card px-3 py-2 text-sm"
        maxLength={120}
        onChange={(event) => setName(event.currentTarget.value)}
        onKeyDown={handleKeyDown}
        placeholder={`${label} 이름을 입력하세요`}
        type="text"
        value={name}
      />
      {kind === "organization" ? (
        <select
          aria-label="기관 유형"
          className="rounded-control border border-line-base bg-surface-card px-3 py-2 text-sm"
          onChange={(event) =>
            setOrganizationType(event.currentTarget.value as OrganizationType)
          }
          value={organizationType}
        >
          {ORGANIZATION_TYPES.map((type) => (
            <option key={type} value={type}>
              {ORGANIZATION_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      ) : null}
      {exactMatch ? (
        <span className="text-xs text-amber-700">
          &quot;{exactMatch}&quot;이(가) 이미 목록에 있습니다. 위 목록에서 선택하세요.
        </span>
      ) : similarNames.length > 0 ? (
        <span className="text-xs text-amber-700">
          비슷한 이름이 있습니다: {similarNames.join(", ")}. 같은 곳이면 목록에서 선택하세요.
        </span>
      ) : null}
      {errorMessage ? <span className="text-xs text-red-700">{errorMessage}</span> : null}
      <div className="flex flex-wrap gap-2">
        <button
          className="rounded-control bg-navy-900 px-3 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
          disabled={!trimmedName || Boolean(exactMatch) || isSaving}
          onClick={() => void handleCreate()}
          type="button"
        >
          {isSaving ? "추가 중..." : "추가"}
        </button>
        <button
          className="rounded-control border border-line-base px-3 py-1.5 text-xs font-medium text-ink-base"
          disabled={isSaving}
          onClick={() => {
            setIsOpen(false);
            setName("");
            setErrorMessage(null);
          }}
          type="button"
        >
          취소
        </button>
      </div>
    </div>
  );
}
