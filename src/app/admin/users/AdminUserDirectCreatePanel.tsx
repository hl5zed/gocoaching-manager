"use client";

import { useRef, useState } from "react";
import type { FormEvent, SyntheticEvent } from "react";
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
import {
  DIRECT_CREATE_PENDING_KEY,
  DirectCreateSuccessCard,
  type DirectCreatePendingInfo,
} from "./DirectCreateSuccessCard";

const MANAGEABLE_USER_ROLES = USER_ROLES.filter(
  (userRole) => userRole !== "super_admin",
);
const ROLE_SCOPE_RULES: Partial<Record<UserRole, ScopeType[]>> = {
  country_admin: ["country"],
  organization_admin: ["organization"],
  church_admin: ["church"],
  group_leader: ["group"],
  coach_maker: ["country", "organization", "church", "group"],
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
  defaultScopeId = "",
  optionsPayload,
  scopeType,
}: {
  coachOptions: AdminUserCoachOption[];
  // 소속에서 미리 고른 범위 값(목록 선택형 범위에서만 사용). 마운트 시 한 번 적용된다.
  defaultScopeId?: string;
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
        <select
          className={sharedClassName}
          defaultValue={
            lookupOptions.some((option) => option.id === defaultScopeId)
              ? defaultScopeId
              : ""
          }
          name="scope_id"
          required
        >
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


const STEPS = [
  { title: "기본 정보", question: "누구를 등록하나요?" },
  { title: "소속", question: "어디 소속인가요?" },
  { title: "역할", question: "어떤 역할을 맡나요?" },
  { title: "확인", question: "이 내용으로 등록할까요?" },
] as const;

const LAST_INPUT_STEP = 2;
const CONFIRM_STEP = 3;
const AFFILIATION_STEP = 1;

// 역할 카드에 보여 줄 한 줄 설명 (화면 표시 전용, 저장 값은 역할 enum 그대로)
const ROLE_DESCRIPTIONS: Partial<Record<UserRole, string>> = {
  coachee: "코칭을 받는 회원",
  coach: "코치이를 맡아 코칭하는 회원",
  coach_maker: "코치를 세우고 돌보는 회원",
  group_leader: "그룹/목장을 이끄는 리더",
  church_admin: "교회 안의 회원과 기록을 관리",
  organization_admin: "기관 안의 회원과 기록을 관리",
  country_admin: "국가 안의 회원과 기록을 관리",
};
// 카드 순서: 자주 쓰는 역할부터. 목록에 없는 새 역할이 생기면 일반 역할 끝에 붙는다.
const BASIC_CARD_ORDER: UserRole[] = ["coachee", "coach", "coach_maker", "group_leader"];
const ADMIN_CARD_ORDER: UserRole[] = ["church_admin", "organization_admin", "country_admin"];
const MANAGEABLE_ROLE_SET = new Set<UserRole>(MANAGEABLE_USER_ROLES);
const ADMIN_ROLE_CARDS = ADMIN_CARD_ORDER.filter((userRole) =>
  MANAGEABLE_ROLE_SET.has(userRole),
);
const BASIC_CARD_ROLES: UserRole[] = [
  ...BASIC_CARD_ORDER.filter((userRole) => MANAGEABLE_ROLE_SET.has(userRole)),
  ...MANAGEABLE_USER_ROLES.filter(
    (userRole) =>
      !BASIC_CARD_ORDER.includes(userRole) && !ADMIN_CARD_ORDER.includes(userRole),
  ),
];

// 소속에서 권한 범위를 미리 고를 때의 우선순위: 가장 작은 단위부터.
type AffiliationScopeType = "group" | "church" | "organization" | "country";
const AFFILIATION_SCOPE_PRIORITY: AffiliationScopeType[] = [
  "group",
  "church",
  "organization",
  "country",
];
const AFFILIATION_FIELD_BY_SCOPE: Record<AffiliationScopeType, string> = {
  group: "group_id",
  church: "church_id",
  organization: "organization_id",
  country: "country_id",
};

type AffiliationValues = Record<AffiliationScopeType, string>;

const EMPTY_AFFILIATION_VALUES: AffiliationValues = {
  group: "",
  church: "",
  organization: "",
  country: "",
};

// 헷갈리기 쉬운 글자(0/O, 1/l/I)를 뺀 임시 비밀번호. 예: Gc-7kq4-Xm2p
const PASSWORD_CHARACTERS =
  "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateTemporaryPassword() {
  const values = new Uint32Array(8);
  window.crypto.getRandomValues(values);
  const characters = Array.from(
    values,
    (value) => PASSWORD_CHARACTERS[value % PASSWORD_CHARACTERS.length],
  ).join("");

  return `Gc-${characters.slice(0, 4)}-${characters.slice(4)}`;
}

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

type EmailCheckStatus = "idle" | "checking" | "available" | "taken" | "error";

type EmailCheckResponse =
  | { ok: true; data: { available: boolean } }
  | { ok: false; error: { code: string; message: string } };

const TAKEN_EMAIL_MESSAGE =
  "이미 등록된 이메일입니다. 회원 목록에서 검색해 기존 회원을 확인해 주세요.";

type SummaryRow = {
  label: string;
  value: string;
};

type SummaryGroup = {
  step: number;
  title: string;
  rows: SummaryRow[];
};

function isFormControl(element: Element): element is FormControl {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  );
}

function getControls(container: HTMLElement | null): FormControl[] {
  if (!container) {
    return [];
  }

  return Array.from(container.querySelectorAll("input, select, textarea")).filter(
    isFormControl,
  );
}

function getControlLabel(control: FormControl) {
  const explicitLabel =
    control.dataset.summaryLabel ?? control.getAttribute("aria-label");

  if (explicitLabel) {
    return explicitLabel;
  }

  return (
    control.closest("label")?.querySelector("span")?.textContent?.trim() ??
    control.name
  );
}

function getControlDisplayValue(control: FormControl) {
  if (control.dataset.summaryValue) {
    return control.dataset.summaryValue;
  }

  if (control instanceof HTMLSelectElement) {
    return control.value ? control.selectedOptions[0]?.text.trim() ?? "" : "";
  }

  return control.value.trim();
}

// 단계 안에서 화면에 보이는 입력칸만 요약에 쓴다(hidden input 제외).
function buildStepRows(container: HTMLElement | null): SummaryRow[] {
  return getControls(container)
    .filter(
      (control) =>
        control.name.length > 0 &&
        !(control instanceof HTMLInputElement && control.type === "hidden") &&
        !(
          control instanceof HTMLInputElement &&
          (control.type === "radio" || control.type === "checkbox") &&
          !control.checked
        ) &&
        !control.disabled,
    )
    .map((control) => ({
      label: getControlLabel(control),
      value: getControlDisplayValue(control),
    }))
    .filter((row) => row.value.length > 0);
}

function StepIndicator({ currentStep }: { currentStep: number }) {
  return (
    <ol aria-label="등록 단계" className="flex flex-wrap items-center gap-2 text-sm">
      {STEPS.map((step, index) => {
        const isCurrent = index === currentStep;
        const isDone = index < currentStep;

        return (
          <li className="flex items-center gap-2" key={step.title}>
            <span
              aria-current={isCurrent ? "step" : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium ${
                isCurrent
                  ? "border-navy-900 bg-navy-900 text-white"
                  : isDone
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-line-base bg-surface-card text-ink-faint"
              }`}
            >
              <span aria-hidden="true">{isDone ? "✓" : index + 1}</span>
              {step.title}
            </span>
            {index < STEPS.length - 1 ? (
              <span aria-hidden="true" className="text-ink-faint">
                ›
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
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
  const [currentStep, setCurrentStep] = useState(0);
  const [summary, setSummary] = useState<SummaryGroup[]>([]);
  const [formKey, setFormKey] = useState(0);
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [showMoreAffiliation, setShowMoreAffiliation] = useState(false);
  const [affiliationValues, setAffiliationValues] = useState<AffiliationValues>(
    EMPTY_AFFILIATION_VALUES,
  );
  const [defaultScopeId, setDefaultScopeId] = useState("");
  const [scopeAutoLabel, setScopeAutoLabel] = useState<string | null>(null);
  const [emailStatus, setEmailStatus] = useState<EmailCheckStatus>("idle");
  const emailInputRef = useRef<HTMLInputElement>(null);
  // 마지막으로 확인한 이메일과 결과. 같은 이메일은 다시 묻지 않는다.
  const emailCheckRef = useRef<{ email: string; available: boolean } | null>(null);
  const emailRequestIdRef = useRef(0);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const stepRefs = useRef<Array<HTMLDivElement | null>>([]);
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
      .then((loadedPayload) => {
        setPayload(loadedPayload);
        setTemporaryPassword(generateTemporaryPassword());
      })
      .catch(() => {
        setError("회원 등록 선택값을 불러오지 못했습니다.");
      })
      .finally(() => {
        setIsLoading(false);
      });
  }

  // 해당 단계의 필수 입력을 확인한다. reportValidity 는 보이는 칸에서만
  // 말풍선을 띄우므로, 현재 화면에 있는 단계에서만 호출한다.
  function findFirstInvalidControl(step: number) {
    return getControls(stepRefs.current[step] ?? null).find(
      (control) => !control.disabled && !control.checkValidity(),
    );
  }

  function buildSummary(): SummaryGroup[] {
    return STEPS.slice(0, LAST_INPUT_STEP + 1).map((step, index) => ({
      step: index,
      title: step.title,
      rows: buildStepRows(stepRefs.current[index] ?? null),
    }));
  }

  function applyEmailResult(input: HTMLInputElement, available: boolean) {
    input.setCustomValidity(available ? "" : TAKEN_EMAIL_MESSAGE);
    setEmailStatus(available ? "available" : "taken");
  }

  // 이메일이 이미 등록됐는지 서버에 묻는다. 결과가 "사용 가능"이거나
  // 확인 자체를 못 했으면 true(진행 가능), 이미 등록됐으면 false.
  // 확인을 못 한 경우에도 등록 API 가 최종으로 다시 막는다.
  async function checkEmailAvailability(): Promise<boolean> {
    const input = emailInputRef.current;

    if (!input) {
      return true;
    }

    const email = input.value.trim().toLowerCase();
    input.setCustomValidity("");

    if (!email || input.validity.typeMismatch) {
      setEmailStatus("idle");
      return true;
    }

    const cached = emailCheckRef.current;

    if (cached && cached.email === email) {
      applyEmailResult(input, cached.available);
      return cached.available;
    }

    const requestId = emailRequestIdRef.current + 1;
    emailRequestIdRef.current = requestId;
    setEmailStatus("checking");

    try {
      const response = await fetch("/api/admin/users/email-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json()) as EmailCheckResponse;

      // 그 사이 이메일을 또 고쳤으면 이전 결과는 버린다.
      if (requestId !== emailRequestIdRef.current) {
        return true;
      }

      if (!result.ok) {
        setEmailStatus("error");
        return true;
      }

      emailCheckRef.current = { email, available: result.data.available };
      applyEmailResult(input, result.data.available);
      return result.data.available;
    } catch {
      if (requestId === emailRequestIdRef.current) {
        setEmailStatus("error");
      }

      return true;
    }
  }

  function handleEmailChange() {
    emailRequestIdRef.current += 1;
    emailInputRef.current?.setCustomValidity("");
    setEmailStatus("idle");
  }

  // 2단계(소속)에서 고른 값을 읽어 둔다. 역할을 고를 때 권한 범위 기본값으로 쓴다.
  function readAffiliationValues(): AffiliationValues {
    const container = stepRefs.current[AFFILIATION_STEP];
    const values = { ...EMPTY_AFFILIATION_VALUES };

    for (const scopeType of AFFILIATION_SCOPE_PRIORITY) {
      const control = container?.querySelector(
        `[name="${AFFILIATION_FIELD_BY_SCOPE[scopeType]}"]`,
      );

      if (control && isFormControl(control)) {
        values[scopeType] = control.value;
      }
    }

    return values;
  }

  function getScopeOptionLabel(scopeType: AffiliationScopeType, id: string) {
    const options = scopeOptionsPayload?.options;

    if (!options) {
      return null;
    }

    if (scopeType === "country") {
      return options.countries.find((country) => country.id === id)?.name ?? null;
    }

    const list =
      scopeType === "organization"
        ? options.organizations
        : scopeType === "church"
          ? options.churches
          : options.groups;

    return list.find((item) => item.id === id)?.name ?? null;
  }

  // 역할이 허용하는 범위 중, 소속에서 고른 가장 작은 단위를 기본값으로 고른다.
  // 화면 기본값일 뿐이며 서버로는 지금과 같은 scope_type / scope_id 가 전송된다.
  function applyDefaultScope(role: UserRole | "", values: AffiliationValues) {
    const allowed = role ? ROLE_SCOPE_RULES[role] ?? [] : [];

    for (const scopeType of AFFILIATION_SCOPE_PRIORITY) {
      const id = values[scopeType];

      if (!id || !allowed.includes(scopeType)) {
        continue;
      }

      const label = getScopeOptionLabel(scopeType, id);

      if (label) {
        setSelectedScopeType(scopeType);
        setDefaultScopeId(id);
        setScopeAutoLabel(`${formatScope(scopeType, null)} · ${label}`);
        return;
      }
    }

    setSelectedScopeType("");
    setDefaultScopeId("");
    setScopeAutoLabel(null);
  }

  function handleRoleChange(role: UserRole) {
    setSelectedRole(role);
    applyDefaultScope(role, affiliationValues);
  }

  function goToStep(step: number) {
    setCurrentStep(step);
    window.requestAnimationFrame(() => {
      detailsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }

  async function handleNext() {
    if (currentStep === 0) {
      await checkEmailAvailability();
    }

    const invalidControl = findFirstInvalidControl(currentStep);

    if (invalidControl) {
      invalidControl.reportValidity();
      return;
    }

    if (currentStep === AFFILIATION_STEP) {
      const values = readAffiliationValues();
      setAffiliationValues(values);

      // 역할을 이미 골랐다가 소속을 고치러 돌아온 경우에도 범위를 다시 맞춘다.
      if (selectedRole) {
        applyDefaultScope(selectedRole, values);
      }
    }

    if (currentStep === LAST_INPUT_STEP) {
      setSummary(buildSummary());
    }

    goToStep(Math.min(currentStep + 1, CONFIRM_STEP));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    // 확인 단계가 아니면 Enter 로 제출되지 않고 다음 단계로 넘어간다.
    if (currentStep !== CONFIRM_STEP) {
      event.preventDefault();
      void handleNext();
      return;
    }

    for (let step = 0; step <= LAST_INPUT_STEP; step += 1) {
      const invalidControl = findFirstInvalidControl(step);

      if (invalidControl) {
        event.preventDefault();
        setCurrentStep(step);
        window.requestAnimationFrame(() => invalidControl.reportValidity());
        return;
      }
    }

    const formData = new FormData(event.currentTarget);
    const pending: DirectCreatePendingInfo = {
      full_name: String(formData.get("full_name") ?? "").trim(),
      email: String(formData.get("email") ?? "").trim(),
      temporary_password: String(formData.get("temporary_password") ?? ""),
    };

    try {
      window.sessionStorage.setItem(
        DIRECT_CREATE_PENDING_KEY,
        JSON.stringify(pending),
      );
    } catch {
      // 저장소를 쓸 수 없어도 등록은 그대로 진행한다(완료 카드에 비밀번호만 빠진다).
    }
  }

  function handleCreateAnother() {
    setFormKey((current) => current + 1);
    setSelectedRole("");
    setSelectedScopeType("");
    setSummary([]);
    setCurrentStep(0);
    setShowMoreAffiliation(false);
    setAffiliationValues(EMPTY_AFFILIATION_VALUES);
    setDefaultScopeId("");
    setScopeAutoLabel(null);
    setTemporaryPassword(generateTemporaryPassword());
    // 방금 등록한 이메일이 "사용 가능"으로 남지 않도록 확인 기록을 지운다.
    emailCheckRef.current = null;
    emailRequestIdRef.current += 1;
    setEmailStatus("idle");

    const details = detailsRef.current;

    if (details) {
      details.open = true;
      window.requestAnimationFrame(() => {
        details.scrollIntoView({ block: "start", behavior: "smooth" });
      });
    }
  }

  const currentStepInfo = STEPS[currentStep];

  return (
    <>
    <DirectCreateSuccessCard onCreateAnother={handleCreateAnother} />
    <details
      className="group mt-6 rounded-md border border-line-base bg-surface-card"
      onToggle={handleToggle}
      ref={detailsRef}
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
          <form
            action="/api/admin/users"
            className="grid gap-5"
            key={formKey}
            method="post"
            noValidate
            onSubmit={handleSubmit}
          >
            <input name="intent" type="hidden" value="create_profile" />

            <div className="grid gap-3">
              <StepIndicator currentStep={currentStep} />
              <h3 className="text-base font-semibold text-ink-strong">
                {currentStep + 1}. {currentStepInfo.question}
              </h3>
            </div>

            {/* 1단계: 기본 정보 */}
            <div
              className={`${currentStep === 0 ? "grid" : "hidden"} gap-4 md:grid-cols-2`}
              ref={(element) => {
                stepRefs.current[0] = element;
              }}
            >
              <label className="grid gap-2">
                <span className="text-sm font-medium text-ink-base">이름</span>
                <input
                  className="rounded-control border border-line-base px-3 py-2 font-sans tracking-normal"
                  maxLength={120}
                  name="full_name"
                  placeholder="홍길동"
                  required
                  type="text"
                />
              </label>
              <label className="grid gap-2">
                <span className="text-sm font-medium text-ink-base">
                  이메일 (로그인 아이디)
                </span>
                <input
                  aria-describedby="direct-create-email-status"
                  aria-invalid={emailStatus === "taken"}
                  className={`rounded-control border px-3 py-2 font-sans tracking-normal ${
                    emailStatus === "taken" ? "border-red-400" : "border-line-base"
                  }`}
                  name="email"
                  onBlur={() => void checkEmailAvailability()}
                  onChange={handleEmailChange}
                  placeholder="name@example.com"
                  ref={emailInputRef}
                  required
                  type="email"
                />
                <span
                  aria-live="polite"
                  className="min-h-5 text-xs leading-5"
                  id="direct-create-email-status"
                >
                  {emailStatus === "checking" ? (
                    <span className="text-ink-faint">등록 여부 확인 중...</span>
                  ) : emailStatus === "available" ? (
                    <span className="text-emerald-700">✓ 사용할 수 있는 이메일입니다</span>
                  ) : emailStatus === "taken" ? (
                    <span className="text-red-700">{TAKEN_EMAIL_MESSAGE}</span>
                  ) : emailStatus === "error" ? (
                    <span className="text-amber-700">
                      지금은 확인하지 못했습니다. 등록할 때 다시 확인합니다.
                    </span>
                  ) : null}
                </span>
              </label>
              <label className="grid gap-2 md:col-span-2">
                <span className="text-sm font-medium text-ink-base">
                  임시 비밀번호
                </span>
                <div className="flex gap-2">
                  <input
                    className="min-w-0 flex-1 rounded-control border border-line-base px-3 py-2 font-mono tracking-normal"
                    maxLength={72}
                    minLength={8}
                    name="temporary_password"
                    onChange={(event) =>
                      setTemporaryPassword(event.currentTarget.value)
                    }
                    required
                    type="text"
                    value={temporaryPassword}
                  />
                  <button
                    className="shrink-0 rounded-control border border-line-base px-3 py-2 text-sm font-medium text-ink-base hover:bg-surface-sunken"
                    onClick={() => setTemporaryPassword(generateTemporaryPassword())}
                    type="button"
                  >
                    새로 만들기
                  </button>
                </div>
                <span className="text-xs leading-5 text-ink-faint">
                  자동으로 만들어 두었습니다. 직접 바꿔도 됩니다(8자 이상). 등록이
                  끝나면 회원에게 보낼 안내문에 함께 담깁니다.
                </span>
              </label>
            </div>

            {/* 2단계: 소속 */}
            <div
              className={`${currentStep === 1 ? "grid" : "hidden"} gap-4`}
              ref={(element) => {
                stepRefs.current[1] = element;
              }}
            >
              <p className="rounded-md border border-line-base bg-surface-app px-3 py-2 text-sm text-ink-muted">
                모르는 칸은 비워 두고 다음으로 넘어가도 됩니다. 나중에 회원
                상세에서 고칠 수 있습니다.
              </p>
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
                  hideSecondaryFields={!showMoreAffiliation}
                  onQuickCreated={handleAffiliationQuickCreated}
                  organizationOptions={payload.options.organizations}
                  regionOptions={payload.options.regions}
                />
                <label
                  className={`${showMoreAffiliation ? "grid" : "hidden"} gap-2`}
                >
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
              <button
                aria-expanded={showMoreAffiliation}
                className="justify-self-start rounded-control border border-line-base px-3 py-2 text-sm font-medium text-ink-base hover:bg-surface-sunken"
                onClick={() => setShowMoreAffiliation((current) => !current)}
                type="button"
              >
                {showMoreAffiliation
                  ? "접기 ▴"
                  : "더 보기: 지역/도시, 그룹/팀/목장, 직분 ▾"}
              </button>
            </div>

            {/* 3단계: 역할 */}
            <div
              className={`${currentStep === 2 ? "grid" : "hidden"} gap-4`}
              ref={(element) => {
                stepRefs.current[2] = element;
              }}
            >
              <fieldset className="grid gap-3">
                <legend className="mb-2 text-sm font-medium text-ink-base">
                  시스템 역할
                </legend>
                {[
                  { title: null, roles: BASIC_CARD_ROLES },
                  { title: "관리자 역할", roles: ADMIN_ROLE_CARDS },
                ].map((roleGroup) => (
                  <div className="grid gap-2" key={roleGroup.title ?? "basic"}>
                    {roleGroup.title ? (
                      <p className="flex items-center gap-2 text-xs font-medium text-ink-muted">
                        {roleGroup.title}
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">
                          권한 주의
                        </span>
                      </p>
                    ) : null}
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      {roleGroup.roles.map((userRole) => {
                        const isSelected = selectedRole === userRole;

                        return (
                          <label
                            className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm ${
                              isSelected
                                ? "border-navy-900 bg-surface-sunken ring-1 ring-navy-900"
                                : "border-line-base hover:bg-surface-sunken"
                            }`}
                            key={userRole}
                          >
                            <input
                              checked={isSelected}
                              className="mt-1"
                              data-summary-label="시스템 역할"
                              data-summary-value={getRoleLabel(userRole)}
                              name="role"
                              onChange={() => handleRoleChange(userRole)}
                              required
                              type="radio"
                              value={userRole}
                            />
                            <span className="grid gap-0.5">
                              <span className="font-semibold text-ink-strong">
                                {getRoleLabel(userRole)}
                              </span>
                              <span className="text-xs leading-5 text-ink-muted">
                                {ROLE_DESCRIPTIONS[userRole] ?? ""}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {selectedRole && ADMIN_LEVEL_ROLES.has(selectedRole) ? (
                  <p className="rounded-md border border-amber-100 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                    이 역할은 선택한 범위 안의 회원과 기록을 관리할 수 있습니다.
                    범위를 꼭 확인하세요.
                  </p>
                ) : null}
                <p className="text-xs text-ink-faint">
                  최고관리자 권한은 이 화면에서 새로 추가할 수 없습니다.
                </p>
              </fieldset>

              {scopeAutoLabel && selectedScopeType ? (
                <p className="rounded-md border border-sky-100 bg-sky-50 px-3 py-2 text-sm text-sky-900">
                  적용 범위를 2단계 소속에서 자동으로 골랐습니다:{" "}
                  <strong className="font-semibold">{scopeAutoLabel}</strong>.
                  다르면 아래에서 바꾸세요.
                </p>
              ) : null}

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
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
                    onChange={(event) => {
                      setSelectedScopeType(event.currentTarget.value as ScopeType | "");
                      setDefaultScopeId("");
                      setScopeAutoLabel(null);
                    }}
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
                  defaultScopeId={defaultScopeId}
                  key={`${selectedRole}-${selectedScopeType}-${defaultScopeId}`}
                  optionsPayload={scopeOptionsPayload ?? payload}
                  scopeType={selectedScopeType}
                />
              </div>
            </div>

            {/* 4단계: 확인 */}
            {currentStep === CONFIRM_STEP ? (
              <div className="grid gap-3">
                {summary.map((group) => (
                  <div
                    className="rounded-md border border-line-base p-4"
                    key={group.title}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-ink-strong">
                        {group.title}
                      </p>
                      <button
                        className="text-sm font-medium text-navy-900 underline-offset-2 hover:underline"
                        onClick={() => goToStep(group.step)}
                        type="button"
                      >
                        고치기
                      </button>
                    </div>
                    {group.rows.length > 0 ? (
                      <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
                        {group.rows.map((row) => (
                          <div className="contents" key={`${row.label}-${row.value}`}>
                            <dt className="text-ink-muted">{row.label}</dt>
                            <dd className="break-all text-ink-base">{row.value}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : (
                      <p className="mt-2 text-sm text-ink-faint">입력 안 함</p>
                    )}
                  </div>
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t border-line-base pt-4">
              {currentStep > 0 ? (
                <button
                  className="rounded-control border border-line-base px-4 py-2.5 text-sm font-medium text-ink-base hover:bg-surface-sunken"
                  onClick={() => goToStep(currentStep - 1)}
                  type="button"
                >
                  이전
                </button>
              ) : null}
              {/* key 를 달리해 "다음" 버튼이 클릭 처리 중 전송 버튼으로 재사용되지 않게 한다.
                  같은 DOM 버튼이 type="submit" 으로 바뀌면 그 클릭으로 폼이 바로 전송된다. */}
              {currentStep < CONFIRM_STEP ? (
                <button
                  className="rounded-control bg-navy-900 px-4 py-2.5 text-sm font-medium text-white"
                  key="next"
                  onClick={() => void handleNext()}
                  type="button"
                >
                  {currentStep === LAST_INPUT_STEP ? "입력 내용 확인" : "다음"}
                </button>
              ) : (
                <button
                  className="rounded-control bg-navy-900 px-4 py-2.5 text-sm font-medium text-white"
                  key="submit"
                  type="submit"
                >
                  이 내용으로 회원 등록
                </button>
              )}
              <span className="text-xs text-ink-faint">
                {currentStep + 1} / {STEPS.length} 단계
              </span>
            </div>
          </form>
        ) : null}
      </div>
    </details>
    </>
  );
}
