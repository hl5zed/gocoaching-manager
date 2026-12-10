"use client";

import { useState } from "react";
import type { SyntheticEvent } from "react";
import { I18nText } from "@/lib/i18n/I18nProvider";
import { formatScope, getRoleLabel } from "@/lib/ui/labels";
import { USER_ROLES, type ScopeType, type UserRole } from "@/types/database";
import {
  AdminUserAffiliationFields,
  type AffiliationQuickCreated,
} from "./AdminUserAffiliationFields";
import {
  loadAdminUsersOptions,
  type AdminUserGenerationOption,
  type AdminUsersOptionsPayload,
} from "./AdminUsersOptionsCache";

const MANAGEABLE_USER_ROLES = USER_ROLES.filter(
  (userRole) => userRole !== "super_admin",
);
const ROLE_SCOPE_RULES: Partial<Record<UserRole, ScopeType[]>> = {
  country_admin: ["country"],
  organization_admin: ["organization"],
  church_admin: ["church"],
  group_leader: ["group"],
  coach_maker: ["organization", "church", "group"],
  coach: ["organization", "church", "group", "coach"],
  coachee: ["organization", "church", "group"],
};
const ADMIN_LEVEL_ROLES = new Set<UserRole>([
  "country_admin",
  "organization_admin",
  "church_admin",
  "group_leader",
  "coach_maker",
]);
const MINISTRY_POSITION_OPTIONS = [
  "목사",
  "사모",
  "선교사",
  "전도사",
  "장로",
  "권사",
  "집사",
  "목자",
  "순장",
  "교사",
  "리더",
  "성도",
  "기타",
];
const FALLBACK_GENERATION_OPTIONS = Array.from({ length: 10 }, (_, index) => ({
  generation_number: index + 1,
  label: `${index + 1}세대`,
}));

function getGenerationOptions(options: AdminUserGenerationOption[]) {
  return options.length > 0 ? options : FALLBACK_GENERATION_OPTIONS;
}

function isLookupScopeType(scopeType: ScopeType | "") {
  return (
    scopeType === "country" ||
    scopeType === "organization" ||
    scopeType === "church" ||
    scopeType === "group"
  );
}

/** 범위 유형이 "코치"일 때 드롭다운에 보여줄 코치 선택값 (값은 코치의 회원 ID) */
export type AdminUserCoachOption = {
  id: string;
  label: string;
};

const MANUAL_SCOPE_ID_VALUE = "__manual__";

function ScopeIdField({
  coachOptions,
  optionsPayload,
  scopeType,
}: {
  coachOptions: AdminUserCoachOption[];
  optionsPayload: AdminUsersOptionsPayload;
  scopeType: ScopeType | "";
}) {
  const [selectedCoachValue, setSelectedCoachValue] = useState("");
  const sharedClassName =
    "rounded-control border border-line-base px-3 py-2 font-sans tracking-normal disabled:bg-surface-sunken disabled:text-ink-faint";

  if (!scopeType) {
    return (
      <label className="grid gap-2 lg:col-span-3">
        <span className="text-sm font-medium text-ink-base">권한 범위</span>
        <input
          className={sharedClassName}
          disabled
          placeholder="권한 범위 유형을 먼저 선택하세요."
          type="text"
        />
        <span className="text-xs leading-5 text-ink-faint">
          이 역할의 권한을 구체적으로 어디에 적용할지 정하는 칸입니다. 예: 권한
          범위 유형을 &quot;기관&quot;으로 고르면 여기서 어느 기관인지 선택합니다.
          관리자 역할은 선택한 범위 안의 회원만 볼 수 있습니다.
        </span>
      </label>
    );
  }

  if (isLookupScopeType(scopeType)) {
    const lookupOptions =
      scopeType === "country"
        ? optionsPayload.options.countries.map((country) => ({
            id: country.id,
            label: `${country.name}${country.code ? ` (${country.code})` : ""}`,
          }))
        : scopeType === "organization"
          ? optionsPayload.options.organizations.map((organization) => ({
              id: organization.id,
              label: organization.name,
            }))
          : scopeType === "church"
            ? optionsPayload.options.churches.map((church) => ({
                id: church.id,
                label: church.name,
              }))
            : optionsPayload.options.groups.map((group) => ({
                id: group.id,
                label: group.name,
              }));

    return (
      <label className="grid gap-2 lg:col-span-3">
        <span className="text-sm font-medium text-ink-base">권한 범위</span>
        <select className={sharedClassName} name="scope_id" required>
          <option value="">권한을 적용할 범위를 선택하세요</option>
          {lookupOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="text-xs leading-5 text-ink-faint">
          이 역할의 권한이 적용될 대상입니다. 관리자 역할은 선택한 범위 안의
          회원만 볼 수 있으며, 회원 소속 정보와 다를 수 있습니다.
        </span>
      </label>
    );
  }

  if (scopeType === "coach" && coachOptions.length > 0) {
    const isManual = selectedCoachValue === MANUAL_SCOPE_ID_VALUE;

    return (
      <div className="grid gap-2 lg:col-span-3">
        <label className="grid gap-2">
          <span className="text-sm font-medium text-ink-base">권한 범위 (코치)</span>
          <select
            className={sharedClassName}
            name={isManual ? undefined : "scope_id"}
            onChange={(event) => setSelectedCoachValue(event.currentTarget.value)}
            required
            value={selectedCoachValue}
          >
            <option value="">기준이 될 코치를 선택하세요</option>
            {coachOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
            <option value={MANUAL_SCOPE_ID_VALUE}>목록에 없음 — 회원 ID 직접 입력</option>
          </select>
        </label>
        {isManual ? (
          <input
            aria-label="코치 회원 ID"
            className={sharedClassName}
            name="scope_id"
            placeholder="코치의 회원 ID를 입력하세요. 예: 3f2a9c1e-7b4d-4e21-9a6f-0c8d5e2b1a77"
            required
            type="text"
          />
        ) : null}
        <span className="text-xs leading-5 text-ink-faint">
          기준이 될 코치를 선택합니다. 실제 코치이 열람 범위는 코칭 관계로
          정해집니다. 내 관리 범위 안의 코치만 표시됩니다.
        </span>
      </div>
    );
  }

  return (
    <label className="grid gap-2 lg:col-span-3">
      <span className="text-sm font-medium text-ink-base">권한 범위 ID</span>
      <input
        className={sharedClassName}
        name="scope_id"
        placeholder="선택한 권한 범위의 ID를 입력하세요."
        required
        type="text"
      />
      <span className="text-xs leading-5 text-ink-faint">
        이 범위는 선택 목록이 준비되지 않아 ID 입력이 필요합니다. 값이 확실한
        경우에만 등록하세요.
      </span>
    </label>
  );
}

export function AdminUserDirectCreatePanel({
  canQuickCreateAffiliations = false,
  coachOptions = [],
}: {
  // 최고관리자일 때만 true. 소속 "새로 추가" 기능을 켠다(생성 API가 최고관리자 전용).
  canQuickCreateAffiliations?: boolean;
  // 범위 유형 "코치" 선택 시 드롭다운 선택값. 비어 있으면 기존 ID 직접 입력 칸을 보여준다.
  coachOptions?: AdminUserCoachOption[];
} = {}) {
  const [payload, setPayload] = useState<AdminUsersOptionsPayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<UserRole | "">("");
  const [selectedScopeType, setSelectedScopeType] = useState<ScopeType | "">("");
  const allowedScopeTypes = selectedRole
    ? ROLE_SCOPE_RULES[selectedRole] ?? []
    : [];
  // 소속 정보에서 "새로 추가"로 만든 기관/세부 교회/그룹. 권한 범위 목록에도 함께 보여 준다.
  const [quickCreatedOrganizations, setQuickCreatedOrganizations] = useState<
    AdminUsersOptionsPayload["options"]["organizations"]
  >([]);
  const [quickCreatedChurches, setQuickCreatedChurches] = useState<
    AdminUsersOptionsPayload["options"]["churches"]
  >([]);
  const [quickCreatedGroups, setQuickCreatedGroups] = useState<
    AdminUsersOptionsPayload["options"]["groups"]
  >([]);
  const scopeOptionsPayload: AdminUsersOptionsPayload | null = payload
    ? {
        ...payload,
        options: {
          ...payload.options,
          organizations: [...payload.options.organizations, ...quickCreatedOrganizations],
          churches: [...payload.options.churches, ...quickCreatedChurches],
          groups: [...payload.options.groups, ...quickCreatedGroups],
        },
      }
    : null;

  function handleAffiliationQuickCreated(created: AffiliationQuickCreated) {
    if (created.kind === "organization") {
      setQuickCreatedOrganizations((current) => [...current, created.item]);
    } else if (created.kind === "church") {
      setQuickCreatedChurches((current) => [...current, created.item]);
    } else {
      setQuickCreatedGroups((current) => [...current, created.item]);
    }
  }

  function handleToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.open || payload || isLoading) {
      return;
    }

    setIsLoading(true);
    setError(null);

    void loadAdminUsersOptions()
      .then(setPayload)
      .catch(() => {
        setError("회원 등록 선택값을 불러오지 못했습니다.");
      })
      .finally(() => {
        setIsLoading(false);
      });
  }

  return (
    <details
      className="group mt-6 rounded-md border border-line-base bg-surface-card"
      onToggle={handleToggle}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold">
            <I18nText k="members.directCreate" fallback="직접 회원 등록" />
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            <I18nText
              k="members.directCreateDescription"
              fallback="기존 이메일 초대 방식은 유지하고, 필요한 경우에만 직접 등록합니다."
            />
          </p>
        </div>
        <span className="rounded-control bg-navy-900 px-4 py-2.5 text-sm font-medium text-white">
          <span className="group-open:hidden">
            <I18nText k="members.openCreate" fallback="회원 등록 열기" />
          </span>
          <span className="hidden group-open:inline">
            <I18nText k="members.closeCreate" fallback="회원 등록 닫기" />
          </span>
        </span>
      </summary>

      <div className="border-t border-line-base px-5 pb-5 pt-4">
        {isLoading ? (
          <div className="rounded-card border border-line-base bg-surface-app p-4 text-sm text-ink-muted">
            회원 등록 선택값을 불러오는 중...
          </div>
        ) : null}

        {error ? (
          <div className="rounded-control border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error}
          </div>
        ) : null}

        {payload ? (
          <>
            <p className="text-sm text-ink-muted">
              <I18nText
                k="members.directCreateHelp"
                fallback="이메일 발송 없이 Supabase Auth 계정을 만들고 기존 프로필/역할 구조에 연결합니다."
              />
            </p>
            <form
              action="/api/admin/users"
              className="mt-4 grid gap-5"
              method="post"
            >
              <input name="intent" type="hidden" value="create_profile" />
              <fieldset className="grid gap-4 rounded-md border border-line-base p-4">
                <legend className="px-1 text-sm font-semibold text-ink-base">
                  기본 정보
                </legend>
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="grid gap-2">
                    <span className="text-sm font-medium text-ink-base">이름</span>
                    <input
                      className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                      maxLength={120}
                      name="full_name"
                      required
                      type="text"
                    />
                  </label>
                  <label className="grid gap-2">
                    <span className="text-sm font-medium text-ink-base">이메일</span>
                    <input
                      className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                      name="email"
                      required
                      type="email"
                    />
                  </label>
                  <label className="grid gap-2 md:col-span-2">
                    <span className="text-sm font-medium text-ink-base">
                      임시 비밀번호
                    </span>
                    <input
                      className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                      maxLength={72}
                      minLength={8}
                      name="temporary_password"
                      required
                      type="text"
                    />
                  </label>
                </div>
              </fieldset>

              <fieldset className="grid gap-4 rounded-md border border-line-base p-4">
                <legend className="px-1 text-sm font-semibold text-ink-base">
                  소속 정보
                </legend>
                <div className="grid gap-4 md:grid-cols-2">
                  <AdminUserAffiliationFields
                    allowQuickCreate={canQuickCreateAffiliations}
                    churchOptions={payload.options.churches}
                    countryOptions={payload.options.countries}
                    errors={{
                      churches: payload.optionErrors?.churches,
                      countries: payload.optionErrors?.countries,
                      groups: payload.optionErrors?.groups,
                      organizations: payload.optionErrors?.organizations,
                      regions: payload.optionErrors?.regions,
                    }}
                    groupOptions={payload.options.groups}
                    onQuickCreated={handleAffiliationQuickCreated}
                    organizationOptions={payload.options.organizations}
                    regionOptions={payload.options.regions}
                  />
                  <label className="grid gap-2">
                    <span className="text-sm font-medium text-ink-base">
                      소속 직분
                    </span>
                    <select
                      className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                      defaultValue=""
                      name="ministry_position"
                    >
                      <option value="">미지정</option>
                      {MINISTRY_POSITION_OPTIONS.map((position) => (
                        <option key={position} value={position}>
                          {position}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </fieldset>

              <fieldset className="grid gap-4 rounded-md border border-line-base p-4">
                <legend className="px-1 text-sm font-semibold text-ink-base">
                  역할 및 세대
                </legend>
                <div className="rounded-md border border-amber-100 bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900">
                  <p>
                    권한 범위는 회원 소속 정보와 다를 수 있습니다. 관리자 권한은
                    해당 범위의 사용자와 기록에 접근할 수 있으므로 신중히
                    선택하세요.
                  </p>
                  <p className="mt-1 text-xs">
                    최고관리자 권한은 이 화면에서 새로 추가할 수 없습니다.
                  </p>
                </div>
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  <label className="grid gap-2">
                    <span className="text-sm font-medium text-ink-base">
                      시스템 역할
                    </span>
                    <select
                      className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                      name="role"
                      onChange={(event) => {
                        setSelectedRole(event.currentTarget.value as UserRole | "");
                        setSelectedScopeType("");
                      }}
                      required
                      value={selectedRole}
                    >
                      <option value="">역할 선택</option>
                      {MANAGEABLE_USER_ROLES.map((userRole) => (
                        <option key={userRole} value={userRole}>
                          {getRoleLabel(userRole)}
                        </option>
                      ))}
                    </select>
                    {selectedRole && ADMIN_LEVEL_ROLES.has(selectedRole) ? (
                      <span className="text-xs leading-5 text-amber-700">
                        관리자 권한은 선택한 범위 안의 관리 기능에 접근할 수
                        있습니다.
                      </span>
                    ) : null}
                  </label>
                  <label className="grid gap-2">
                    <span className="text-sm font-medium text-ink-base">세대</span>
                    <select
                      className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                      defaultValue=""
                      name="generation_number"
                    >
                      <option value="">미지정</option>
                      {getGenerationOptions(payload.options.generations).map(
                        (generation) => (
                          <option
                            key={generation.generation_number}
                            value={generation.generation_number}
                          >
                            {generation.label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="grid gap-2">
                    <span className="text-sm font-medium text-ink-base">
                      권한 범위 유형
                    </span>
                    <select
                      className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal disabled:bg-surface-sunken disabled:text-ink-faint"
                      disabled={!selectedRole}
                      name="scope_type"
                      onChange={(event) =>
                        setSelectedScopeType(event.currentTarget.value as ScopeType | "")
                      }
                      required
                      value={selectedScopeType}
                    >
                      <option value="">
                        {selectedRole ? "권한 범위 선택" : "역할을 먼저 선택하세요"}
                      </option>
                      {allowedScopeTypes.map((scopeType) => (
                        <option key={scopeType} value={scopeType}>
                          {formatScope(scopeType, null)}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs leading-5 text-ink-faint">
                      권한이 미치는 단위(국가·기관·교회·그룹 등)를 고릅니다.
                      관리자 역할은 선택한 범위 안의 회원만 볼 수 있습니다.
                    </span>
                    {selectedRole === "coachee" ? (
                      <span className="text-xs leading-5 text-ink-faint">
                        코칭 대상자는 보통 본인이 속한 교회 또는 그룹을 고릅니다.
                      </span>
                    ) : null}
                    {selectedRole === "coach" ? (
                      <span className="text-xs leading-5 text-ink-faint">
                        코치가 어떤 코치이를 볼 수 있는지는 코칭 관계로 정해집니다.
                        권한 범위는 참고용 소속 범위이며, 등록 후 코칭 관계를
                        연결하세요.
                      </span>
                    ) : null}
                  </label>
                  <ScopeIdField
                    coachOptions={coachOptions}
                    key={selectedScopeType}
                    optionsPayload={scopeOptionsPayload ?? payload}
                    scopeType={selectedScopeType}
                  />
                </div>
              </fieldset>

              <div>
                <button
                  className="rounded-control bg-navy-900 px-4 py-2.5 text-sm font-medium text-white"
                  type="submit"
                >
                  직접 회원 등록
                </button>
                <p className="mt-2 text-sm text-ink-faint">
                  생성 성공 후 임시 비밀번호를 사용자에게 직접 전달하세요.
                </p>
              </div>
            </form>
          </>
        ) : null}
      </div>
    </details>
  );
}
