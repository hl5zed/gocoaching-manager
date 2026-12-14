import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { MoksilgiAreaCard } from "@/components/coachee/MoksilgiAreaCard";
import { MoksilgiMonthlyAreaSaveButton } from "@/components/coachee/MoksilgiMonthlyRecordForm";
import { MoksilgiPastePanel } from "@/components/coachee/MoksilgiPastePanel";
import { MoksilgiPrintSummary } from "@/components/coachee/MoksilgiPrintSummary";
import {
  MoksilgiAppBar,
  MoksilgiProgressCard,
  MoksilgiSection,
  MoksilgiSectionNav,
} from "@/components/coachee/MoksilgiSection";
import { CoacheePrintStyles } from "@/components/print/CoacheePrintStyles";
import { PrintPageButton } from "@/components/print/PrintPageButton";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { I18nText } from "@/lib/i18n/I18nProvider";
import {
  applyMyMoksilgiAreaTemplate,
  deleteMyMoksilgiDetailGoal,
  getActiveMoksilgiAreaTemplateOptions,
  getMyMoksilgi,
  isCustomMoksilgiArea,
  saveMyMoksilgiAreaLabel,
  saveMyMoksilgiDetailGoal,
  saveMyMoksilgiPlan,
  setMyMoksilgiAreaVisibility,
  MOKSILGI_VERSION_TYPE_LABELS,
  type MoksilgiCoreValue,
  type MoksilgiDetailGoal,
  type MoksilgiGoalArea,
  type MoksilgiAreaTemplateOption,
  type MoksilgiPlan,
} from "@/lib/api/my-coaching/moksilgi";
import { getMoksilgiVersions } from "@/lib/api/my-coaching/moksilgi-versions";
import { submitMoksilgiToCoach } from "@/lib/api/my-coaching/moksilgi-submit";
import { getMyMoksilgiCoachReviews, type CoacheeReviewItem } from "@/lib/api/my-coaching/moksilgi-feedback";
import type { Json, MoksilgiMeasurementType, MoksilgiReviewStatus, MoksilgiVersionType } from "@/types/database";
import {
  buildMoksilgiPeriodMonths,
  calculateMoksilgiElapsedMonths,
  calculateMoksilgiElapsedRate,
  getMoksilgiPeriodStatus,
} from "@/lib/coaching/moksilgi-period";
import {
  DEFAULT_TIMEZONE,
  getCurrentMonthInTimezone,
  getCurrentYearInTimezone,
} from "@/lib/timezone";

/** 저장된 기간 기준으로 총 개월 수·경과 상태를 안내한다(성취표·나의 성장과 같은 기간 계산) */
function PeriodStatusNote({ plan }: { plan: MoksilgiPlan | null }) {
  if (!plan || (!plan.period_start && !plan.period_end)) {
    return (
      <p className="rounded-control bg-surface-sunken px-3 py-2 text-xs text-ink-muted sm:col-span-2">
        기간 시작일·종료일을 입력하면 달성률과 성취표가 이 기간 기준으로 계산됩니다.
      </p>
    );
  }

  const periodMonths = buildMoksilgiPeriodMonths(plan.period_start, plan.period_end);

  if (periodMonths.length === 0) {
    return (
      <p className="rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:col-span-2">
        저장된 기간이 비어 있거나 종료일이 시작일보다 빠릅니다. 기간을 바로잡기 전까지는 달력 연도
        기준으로 계산됩니다.
      </p>
    );
  }

  const today = {
    year: getCurrentYearInTimezone(DEFAULT_TIMEZONE),
    month: getCurrentMonthInTimezone(DEFAULT_TIMEZONE),
  };
  const totalMonths = periodMonths.length;
  const elapsedMonths = calculateMoksilgiElapsedMonths(periodMonths, today);
  const status = getMoksilgiPeriodStatus(periodMonths, today);
  const statusText =
    status === "before"
      ? "기간 시작 전"
      : status === "ended"
        ? "기간 종료"
        : `현재 ${elapsedMonths}개월째`;

  return (
    <p className="rounded-control bg-surface-sunken px-3 py-2 text-xs text-ink-muted sm:col-span-2">
      저장된 기간: 총 {totalMonths}개월 · {statusText} (경과율{" "}
      {calculateMoksilgiElapsedRate(elapsedMonths, totalMonths).toFixed(0)}%) — 세부목표의 기간
      목표량은 이 기간 전체의 목표입니다.
    </p>
  );
}


const INPUT_CLASS =
  "mt-2 w-full rounded-control border border-line-base bg-surface-card px-3 py-2 text-ink-base outline-none focus:border-brand-600";
const LABEL_CLASS = "text-sm font-medium text-ink-muted";

const MEASUREMENT_OPTIONS: Array<{
  value: MoksilgiMeasurementType;
  labelKey: string;
  fallback: string;
}> = [
  {
    value: "daily_check",
    labelKey: "myCoaching.moksilgi.measurement.dailyCheck",
    fallback: "매일 실행 확인",
  },
  {
    value: "weekly_count",
    labelKey: "myCoaching.moksilgi.measurement.weeklyCount",
    fallback: "매주 실행 확인",
  },
  {
    value: "monthly_number",
    labelKey: "myCoaching.moksilgi.measurement.monthlyNumber",
    fallback: "월간 수치 입력",
  },
  {
    value: "monthly_comment",
    labelKey: "myCoaching.moksilgi.measurement.monthlyComment",
    fallback: "COMMENT",
  },
];

const SECTION_NAV = [
  { anchorId: "section-basic", label: "기본정보" },
  { anchorId: "section-mission", label: "사명" },
  { anchorId: "section-vision", label: "비전" },
  { anchorId: "section-core", label: "핵심가치" },
  { anchorId: "section-goal", label: "목표" },
  { anchorId: "section-strategy", label: "실행전략" },
] as const;

type EditSection = "basic" | "mission" | "vision" | "core" | "goal";

function normalizeMessage(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }

  return value ?? "";
}

function normalizeEditSection(
  value: string | string[] | undefined,
): EditSection | null {
  const raw = normalizeMessage(value);
  if (
    raw === "basic" ||
    raw === "mission" ||
    raw === "vision" ||
    raw === "core" ||
    raw === "goal"
  ) {
    return raw;
  }

  return null;
}

function jsonArray(value: Json): Json[] {
  return Array.isArray(value) ? value : [];
}

function coreValuesFromPlan(
  plan: MoksilgiPlan | null,
  defaults: MoksilgiCoreValue[],
) {
  if (!plan) {
    return defaults;
  }

  const values = jsonArray(plan.core_values_json)
    .map((item) => {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        return null;
      }

      return {
        value_name:
          typeof item.value_name === "string" ? item.value_name : "",
        meaning: typeof item.meaning === "string" ? item.meaning : "",
        practice_example:
          typeof item.practice_example === "string"
            ? item.practice_example
            : "",
      };
    })
    .filter((item): item is MoksilgiCoreValue => item !== null);

  return values.length > 0 ? values : defaults;
}

function strategiesFromGoal(goal: MoksilgiDetailGoal) {
  return jsonArray(goal.strategies_json).filter(
    (item): item is string => typeof item === "string",
  );
}

function fieldValue(value: string | number | null | undefined) {
  return value ?? "";
}

function displayValue(value: string | number | null) {
  if (value === null) {
    return "-";
  }

  if (typeof value === "number") {
    return String(value);
  }

  return value.trim().length > 0 ? value : "-";
}

function hasText(value: string | null | undefined) {
  return Boolean(value?.trim());
}

function isBasicComplete(plan: MoksilgiPlan | null) {
  if (!plan) return false;
  return (
    hasText(plan.title) &&
    hasText(plan.period_start) &&
    hasText(plan.period_end) &&
    hasText(plan.author_name)
  );
}

function isMissionComplete(plan: MoksilgiPlan | null) {
  return hasText(plan?.mission_statement);
}

function isVisionComplete(plan: MoksilgiPlan | null) {
  if (!plan) return false;
  return hasText(plan.vision_statement) || plan.vision_year !== null;
}

function isCoreComplete(coreValues: MoksilgiCoreValue[]) {
  return coreValues.some(
    (value) =>
      hasText(value.value_name) ||
      hasText(value.meaning) ||
      hasText(value.practice_example),
  );
}

function isGoalComplete(plan: MoksilgiPlan | null) {
  return hasText(plan?.main_goal);
}

function isStrategyComplete(detailGoals: MoksilgiDetailGoal[]) {
  return detailGoals.length > 0;
}

function basicSummary(plan: MoksilgiPlan | null) {
  if (!plan) return "";
  return [plan.title, plan.author_name, plan.region_name]
    .filter((value) => hasText(value))
    .join(" · ");
}

function missionSummary(plan: MoksilgiPlan | null) {
  return plan?.mission_statement?.trim() ?? "";
}

function visionSummary(plan: MoksilgiPlan | null) {
  if (!plan) return "";
  const statement = plan.vision_statement?.trim();
  const parts = [
    plan.vision_year ? `비전 목표 연도: ${plan.vision_year}년` : null,
    statement ? `비전 문장: ${statement}` : null,
  ].filter(Boolean);
  return parts.join("\n");
}

function coreSummary(coreValues: MoksilgiCoreValue[]) {
  const names = coreValues
    .map((value) => value.value_name.trim())
    .filter((value) => value.length > 0);
  return names.join(", ");
}

function goalSummary(plan: MoksilgiPlan | null) {
  return plan?.main_goal?.trim() ?? "";
}

function measurementLabel(value: string) {
  const option = MEASUREMENT_OPTIONS.find((item) => item.value === value);

  if (!option) {
    return value;
  }

  return <I18nText k={option.labelKey} fallback={option.fallback} />;
}

const AREA_TRANSLATION_KEY_BY_AREA_KEY: Record<
  MoksilgiGoalArea["area_key"],
  { subtitle: string; title: string }
> = {
  intellectual: {
    subtitle: "myCoaching.moksilgi.goal.intellectual.subtitle",
    title: "myCoaching.moksilgi.goal.intellectual.title",
  },
  other: {
    subtitle: "myCoaching.moksilgi.goal.other.subtitle",
    title: "myCoaching.moksilgi.goal.other.title",
  },
  physical: {
    subtitle: "myCoaching.moksilgi.goal.physical.subtitle",
    title: "myCoaching.moksilgi.goal.physical.title",
  },
  social: {
    subtitle: "myCoaching.moksilgi.goal.social.subtitle",
    title: "myCoaching.moksilgi.goal.social.title",
  },
  spiritual: {
    subtitle: "myCoaching.moksilgi.goal.spiritual.subtitle",
    title: "myCoaching.moksilgi.goal.spiritual.title",
  },
};

async function savePlanAction(formData: FormData) {
  "use server";

  const result = await saveMyMoksilgiPlan(formData);

  if (!result.ok) {
    redirect("/my-coaching/moksilgi?error=plan");
  }

  redirect("/my-coaching/moksilgi?saved=plan");
}

// 세부 목표 저장/삭제 후에도 해당 영역 카드를 펼친 채 같은 위치로 돌아오도록 한다.
function areaAnchorId(areaId: string) {
  return `moksilgi-area-${areaId}`;
}

function newGoalAnchorId(areaId: string) {
  return `moksilgi-new-goal-${areaId}`;
}

function goalAnchorId(goalId: string) {
  return `moksilgi-goal-${goalId}`;
}

function detailGoalRedirectUrl(
  key: "saved" | "error",
  value: string,
  areaId: string,
  anchorId: string,
) {
  if (!areaId) {
    return `/my-coaching/moksilgi?${key}=${value}`;
  }

  return `/my-coaching/moksilgi?${key}=${value}&area=${encodeURIComponent(areaId)}#${encodeURIComponent(anchorId)}`;
}

function formString(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

// 한 영역의 세부 목표 입력칸들이 영역 하단의 저장 폼 하나로 제출되므로, 목표별로 이름을 구분한다.
const NEW_DETAIL_GOAL_KEY = "new";

function areaFormId(areaId: string) {
  return `moksilgi-area-form-${areaId}`;
}

function detailGoalFieldPrefix(goalKey: string) {
  return `goal_${goalKey}__`;
}

const DETAIL_GOAL_CONTENT_FIELDS = [
  "detail_title",
  "detail_description",
  "annual_target",
  "monthly_target",
  "unit",
  "strategy_1",
  "strategy_2",
  "strategy_3",
] as const;

async function saveAreaDetailGoalsAction(formData: FormData) {
  "use server";

  const planId = formString(formData, "plan_id");
  const areaId = formString(formData, "area_id");
  const goalKeys = [
    ...new Set(
      formData
        .getAll("goal_keys")
        .filter((value): value is string => typeof value === "string" && value.length > 0),
    ),
  ];

  let attemptedCount = 0;
  let failedCount = 0;
  // 기존 세부 목표 저장 로직을 목표마다 순서대로 그대로 사용한다.
  for (const goalKey of goalKeys) {
    const prefix = detailGoalFieldPrefix(goalKey);
    const goalFormData = new FormData();
    goalFormData.set("plan_id", planId);
    goalFormData.set("area_id", areaId);
    goalFormData.set("detail_goal_id", goalKey === NEW_DETAIL_GOAL_KEY ? "" : goalKey);
    for (const [key, value] of formData.entries()) {
      if (key.startsWith(prefix)) {
        goalFormData.append(key.slice(prefix.length), value);
      }
    }

    // "세부 목표 추가" 칸을 비워 두었다면 새 목표를 만들지 않는다.
    if (
      goalKey === NEW_DETAIL_GOAL_KEY &&
      DETAIL_GOAL_CONTENT_FIELDS.every((field) => formString(goalFormData, field) === "")
    ) {
      continue;
    }

    attemptedCount += 1;
    const result = await saveMyMoksilgiDetailGoal(goalFormData);
    if (!result.ok) {
      failedCount += 1;
    }
  }

  const base = `/my-coaching/moksilgi?area=${encodeURIComponent(areaId)}`;
  const anchor = `#${encodeURIComponent(areaAnchorId(areaId))}`;

  if (attemptedCount === 0) {
    redirect(`${base}&error=detail-empty${anchor}`);
  }

  if (failedCount > 0) {
    redirect(
      `${base}&error=detail&failed=${failedCount}&total=${attemptedCount}${anchor}`,
    );
  }

  redirect(`${base}&saved=detail${anchor}`);
}

// 목표 영역 이름·설명만 바꾼다. 내부 영역 값(area_key)과 성취율 계산은 그대로다.
async function saveAreaLabelAction(formData: FormData) {
  "use server";

  const areaId = formString(formData, "area_id");
  const result = await saveMyMoksilgiAreaLabel(formData);

  if (!result.ok) {
    redirect(detailGoalRedirectUrl("error", "area-label", areaId, areaAnchorId(areaId)));
  }

  redirect(detailGoalRedirectUrl("saved", "area-label", areaId, areaAnchorId(areaId)));
}

// 관리자가 만든 영역 양식을 골라 목표 1~4 칸 이름을 한 번에 바꾼다.
async function applyAreaTemplateAction(formData: FormData) {
  "use server";

  const result = await applyMyMoksilgiAreaTemplate(formData);

  if (!result.ok) {
    redirect("/my-coaching/moksilgi?error=area-template#section-strategy");
  }

  redirect("/my-coaching/moksilgi?saved=area-template#section-strategy");
}

// 목표 영역을 "사용 안 함"으로 숨기거나 다시 보이게 한다. 성취율 계산 규칙은 그대로다.
async function setAreaVisibilityAction(formData: FormData) {
  "use server";

  const mode = formString(formData, "mode");
  const result = await setMyMoksilgiAreaVisibility(formData);

  if (!result.ok) {
    redirect("/my-coaching/moksilgi?error=area-visibility#section-strategy");
  }

  redirect(
    `/my-coaching/moksilgi?saved=${mode === "show" ? "area-show" : "area-hide"}#section-strategy`,
  );
}

async function deleteDetailGoalAction(formData: FormData) {
  "use server";

  const areaId = formString(formData, "area_id");
  const result = await deleteMyMoksilgiDetailGoal(formData);

  if (!result.ok) {
    redirect(
      detailGoalRedirectUrl("error", "detail-delete", areaId, areaAnchorId(areaId)),
    );
  }

  redirect(
    detailGoalRedirectUrl("saved", "detail-delete", areaId, areaAnchorId(areaId)),
  );
}

async function submitToCoachAction(formData: FormData) {
  "use server";

  const planId = String(formData.get("plan_id") ?? "");
  const result = await submitMoksilgiToCoach(planId);

  if (!result.ok) {
    redirect("/my-coaching/moksilgi?error=submit");
  }

  redirect("/my-coaching/moksilgi?saved=submitted");
}

// 단위 입력 시 한/영 전환 없이 고를 수 있도록 자주 쓰는 단위를 추천한다.
const UNIT_SUGGESTIONS = [
  "회",
  "번",
  "권",
  "장",
  "쪽",
  "절",
  "시간",
  "분",
  "일",
  "명",
  "개",
] as const;

function TextInput({
  label,
  name,
  value,
  maxLength,
  helpText,
  placeholder,
  type = "text",
  step,
  pattern,
  inputMode,
  title,
  list,
  form,
}: {
  label: ReactNode;
  name: string;
  value?: string | number | null;
  maxLength?: number;
  helpText?: ReactNode;
  placeholder?: string;
  type?: string;
  step?: string;
  pattern?: string;
  inputMode?: "numeric" | "decimal" | "text";
  title?: string;
  list?: string;
  form?: string;
}) {
  return (
    <label className="block">
      <span className={LABEL_CLASS}>{label}</span>
      <input
        className={INPUT_CLASS}
        defaultValue={fieldValue(value)}
        form={form}
        maxLength={maxLength}
        name={name}
        placeholder={placeholder}
        step={step}
        type={type}
        pattern={pattern}
        inputMode={inputMode}
        title={title}
        list={list}
      />
      {helpText ? (
        <span className="mt-1 block text-xs leading-5 text-ink-muted">{helpText}</span>
      ) : null}
    </label>
  );
}

function TextArea({
  label,
  name,
  value,
  maxLength,
  rows = 4,
  form,
}: {
  label: ReactNode;
  name: string;
  value?: string | null;
  maxLength?: number;
  rows?: number;
  form?: string;
}) {
  return (
    <label className="block">
      <span className={LABEL_CLASS}>{label}</span>
      <textarea
        className={INPUT_CLASS}
        defaultValue={value ?? ""}
        form={form}
        maxLength={maxLength}
        name={name}
        rows={rows}
      />
    </label>
  );
}

function PlanForm({
  coreValues,
  editSection,
  plan,
}: {
  plan: MoksilgiPlan | null;
  coreValues: MoksilgiCoreValue[];
  editSection: EditSection | null;
}) {
  const visibleCoreValues = [...coreValues];

  while (visibleCoreValues.length < 5) {
    visibleCoreValues.push({
      value_name: "",
      meaning: "",
      practice_example: "",
    });
  }

  const sectionOpen = (section: EditSection) =>
    editSection === section || (!plan && section === "basic" && editSection === null);

  return (
    <form action={savePlanAction} className="space-y-4" id="moksilgi-plan-form">
      <input name="plan_id" type="hidden" value={plan?.id ?? ""} />

      <MoksilgiSection
        anchorId="section-basic"
        editQuery="basic"
        isComplete={isBasicComplete(plan)}
        isOpen={sectionOpen("basic")}
        summaryText={basicSummary(plan)}
        title={<I18nText k="myCoaching.moksilgi.basicInfo" fallback="기본 정보" />}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.title" fallback="제목" />} maxLength={160} name="title" value={plan?.title ?? "목표와 실행전략 기획안"} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.subtitle" fallback="부제" />} maxLength={160} name="subtitle" value={plan?.subtitle ?? "목실기와 체크리스트"} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.periodStartDate" fallback="기간 시작일" />} name="period_start" type="date" value={plan?.period_start} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.periodEndDate" fallback="기간 종료일" />} name="period_end" type="date" value={plan?.period_end} />
          <PeriodStatusNote plan={plan} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.writtenDate" fallback="작성일" />} name="written_at" type="date" value={plan?.written_at} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.author" fallback="작성자" />} maxLength={120} name="author_name" value={plan?.author_name} />
          <TextInput
            helpText={
              <>
                <I18nText
                  k="myCoaching.moksilgi.form.communityPlaceholder"
                  fallback="예: 태국 / CCT 22노회 / 치앙라이 교회 / 코칭그룹"
                />
                <br />
                <I18nText
                  k="myCoaching.moksilgi.form.communityHelp"
                  fallback="내가 속한 국가와 함께 신앙과 사역을 나누는 공동체를 기록합니다."
                />
              </>
            }
            label={<I18nText k="myCoaching.moksilgi.form.community" fallback="국가/소속/공동체" />}
            maxLength={120}
            name="region_name"
            value={plan?.region_name}
          />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.regionalLeader" fallback="지역팀장" />} maxLength={120} name="regional_leader_name" value={plan?.regional_leader_name} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.coach" fallback="코치" />} maxLength={120} name="coach_name" value={plan?.coach_name} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.role" fallback="직책" />} maxLength={80} name="role_label" value={plan?.role_label} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.generation" fallback="세대" />} maxLength={80} name="generation_label" value={plan?.generation_label} />
          <input name="team_name" type="hidden" value={plan?.team_name ?? ""} />
        </div>
      </MoksilgiSection>

      <MoksilgiSection
        anchorId="section-mission"
        editQuery="mission"
        isComplete={isMissionComplete(plan)}
        isOpen={sectionOpen("mission")}
        summaryText={missionSummary(plan)}
        title={<I18nText k="myCoaching.moksilgi.missionTitle" fallback="Ⅰ. 사명선언서 (Mission)" />}
      >
        <div className="grid gap-4">
          <TextArea label={<I18nText k="myCoaching.moksilgi.form.missionStatement" fallback="사명선언 문장" />} maxLength={3000} name="mission_statement" value={plan?.mission_statement} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.relatedBibleVerse" fallback="관련 성경구절" />} maxLength={120} name="mission_bible_verse" value={plan?.mission_bible_verse} />
          <TextArea label={<I18nText k="myCoaching.moksilgi.form.missionDescription" fallback="사명 설명" />} maxLength={4000} name="mission_description" value={plan?.mission_description} />
        </div>
      </MoksilgiSection>

      <MoksilgiSection
        anchorId="section-vision"
        editQuery="vision"
        isComplete={isVisionComplete(plan)}
        isOpen={sectionOpen("vision")}
        summaryText={visionSummary(plan)}
        title={<I18nText k="myCoaching.moksilgi.visionTitle" fallback="Ⅱ. 비전 (Vision)" />}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.visionTargetYear" fallback="비전 목표 연도" />} helpText="숫자 4자리만 입력하세요 (예: 2030). '까지' 같은 문장은 아래 비전 문장에 적어 주세요." inputMode="numeric" maxLength={4} name="vision_year" pattern="[0-9]{4}" placeholder="2030" title="연도는 숫자 4자리로 입력하세요 (예: 2030)" value={plan?.vision_year} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.keyMetric" fallback="핵심 수치" />} maxLength={1000} name="vision_metrics" value={plan?.vision_metrics} />
          <TextInput label={<I18nText k="myCoaching.moksilgi.form.target" fallback="대상" />} maxLength={1000} name="vision_target" value={plan?.vision_target} />
        </div>
        <div className="mt-4 grid gap-4">
          <TextArea label={<I18nText k="myCoaching.moksilgi.form.visionStatement" fallback="비전 문장" />} maxLength={3000} name="vision_statement" value={plan?.vision_statement} />
          <TextArea label={<I18nText k="myCoaching.moksilgi.form.visionDescription" fallback="비전 설명" />} maxLength={4000} name="vision_description" value={plan?.vision_description} />
        </div>
      </MoksilgiSection>

      <MoksilgiSection
        anchorId="section-core"
        editQuery="core"
        isComplete={isCoreComplete(visibleCoreValues)}
        isOpen={sectionOpen("core")}
        summaryText={coreSummary(visibleCoreValues)}
        title={<I18nText k="myCoaching.moksilgi.coreValueTitle" fallback="Ⅲ. 핵심가치 (Core Value)" />}
      >
        <div className="grid gap-4">
          {visibleCoreValues.slice(0, 5).map((value, index) => (
            <div className="grid gap-4 rounded-card border border-line-base bg-surface-app p-4 md:grid-cols-3" key={index}>
              <TextInput label={<I18nText k="myCoaching.moksilgi.form.valueName" fallback="가치명" />} maxLength={120} name={`core_value_name_${index}`} value={value.value_name} />
              <TextInput label={<I18nText k="myCoaching.moksilgi.form.meaning" fallback="의미" />} maxLength={1000} name={`core_value_meaning_${index}`} value={value.meaning} />
              <TextInput label={<I18nText k="myCoaching.moksilgi.form.practice" fallback="실천 모습" />} maxLength={1000} name={`core_value_practice_${index}`} value={value.practice_example} />
            </div>
          ))}
        </div>
      </MoksilgiSection>

      <MoksilgiSection
        anchorId="section-goal"
        editQuery="goal"
        isComplete={isGoalComplete(plan)}
        isOpen={sectionOpen("goal")}
        summaryText={goalSummary(plan)}
        title={<I18nText k="myCoaching.moksilgi.goalTitle" fallback="Ⅳ. 목표" />}
      >
        <div className="grid gap-4">
          <TextArea label={<I18nText k="myCoaching.moksilgi.form.overallGoalStatement" fallback="전체 목표 문장" />} maxLength={1000} name="main_goal" value={plan?.main_goal} />
          <TextArea label={<I18nText k="myCoaching.moksilgi.form.goalDescription" fallback="목표 설명" />} maxLength={3000} name="main_goal_description" value={plan?.main_goal_description} />
        </div>
      </MoksilgiSection>

      <input name="status" type="hidden" value={plan?.status ?? "active"} />
    </form>
  );
}

// 입력칸만 그린다. 실제 제출은 영역 하단의 "이 영역 모두 저장" 폼(form 속성으로 연결)이 한 번에 처리한다.
function DetailGoalForm({
  area,
  detailGoal,
}: {
  area: MoksilgiGoalArea;
  detailGoal?: MoksilgiDetailGoal;
}) {
  const strategies = detailGoal ? strategiesFromGoal(detailGoal) : [];
  const unitListId = `moksilgi-unit-options-${detailGoal?.id ?? `new-${area.id}`}`;
  const formId = areaFormId(area.id);
  const goalKey = detailGoal?.id ?? NEW_DETAIL_GOAL_KEY;
  const prefix = detailGoalFieldPrefix(goalKey);

  return (
    <div className="mt-4 grid gap-4 rounded-card border border-line-base bg-surface-card p-4">
      <input form={formId} name="goal_keys" type="hidden" value={goalKey} />
      <TextInput form={formId} label={<I18nText k="myCoaching.moksilgi.detailGoal.title" fallback="세부 목표 제목" />} maxLength={300} name={`${prefix}detail_title`} value={detailGoal?.title} />
      <TextArea form={formId} label={<I18nText k="myCoaching.moksilgi.detailGoal.description" fallback="세부 목표 설명" />} maxLength={3000} name={`${prefix}detail_description`} rows={3} value={detailGoal?.description} />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextInput form={formId} label={<I18nText k="myCoaching.moksilgi.detailGoal.yearlyTarget" fallback="기간 목표량" />} name={`${prefix}annual_target`} type="number" value={detailGoal?.annual_target} />
        <TextInput form={formId} label={<I18nText k="myCoaching.moksilgi.detailGoal.monthlyTarget" fallback="월 목표량" />} name={`${prefix}monthly_target`} placeholder="0.0" step="0.1" type="number" value={detailGoal?.monthly_target} />
        <TextInput
          form={formId}
          helpText="목록에서 고르거나 직접 입력하세요."
          label={<I18nText k="myCoaching.moksilgi.detailGoal.unit" fallback="단위" />}
          list={unitListId}
          maxLength={40}
          name={`${prefix}unit`}
          value={detailGoal?.unit}
        />
        <datalist id={unitListId}>
          {UNIT_SUGGESTIONS.map((unit) => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
      </div>
      <label className="block">
        <span className={LABEL_CLASS}>
          <I18nText k="myCoaching.moksilgi.detailGoal.measurementMethod" fallback="측정 방식" />
        </span>
        <select
          className={INPUT_CLASS}
          defaultValue={detailGoal?.measurement_type ?? "monthly_number"}
          form={formId}
          name={`${prefix}measurement_type`}
        >
          {MEASUREMENT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              <I18nText k={option.labelKey} fallback={option.fallback} />
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-4 md:grid-cols-3">
        {[1, 2, 3].map((index) => (
          <TextInput
            form={formId}
            key={index}
            label={<I18nText k={`myCoaching.moksilgi.detailGoal.actionStrategy${index}`} fallback={`실행전략 ${index}`} />}
            maxLength={1000}
            name={`${prefix}strategy_${index}`}
            value={strategies[index - 1] ?? ""}
          />
        ))}
      </div>
    </div>
  );
}

export default async function MyMoksilgiPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const result = await getMyMoksilgi();

  if (!result.ok && result.error.code === "UNAUTHORIZED") {
    redirect("/login?redirectTo=%2Fmy-coaching%2Fmoksilgi");
  }

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const saved = normalizeMessage(resolvedSearchParams.saved);
  const error = normalizeMessage(resolvedSearchParams.error);
  const openAreaId = normalizeMessage(resolvedSearchParams.area);
  const detailSaveFailed = Number(normalizeMessage(resolvedSearchParams.failed)) || 0;
  const detailSaveTotal = Number(normalizeMessage(resolvedSearchParams.total)) || 0;
  // "완료" 링크가 항상 현재 URL과 달라 페이지를 새로 불러오도록(=영역 카드가 닫히도록) 렌더 시각을 붙인다.
  const closeToken = String(Date.now());

  const plan = result.ok ? result.data.plan : null;
  let versions: Array<{
    id: string;
    version_number: number;
    version_type: MoksilgiVersionType;
    change_reason: string | null;
    created_at: string;
    is_approved: boolean;
  }> = [];
  let coachReviews: CoacheeReviewItem[] = [];
  let areaTemplates: MoksilgiAreaTemplateOption[] = [];
  if (plan) {
    const [versionsResult, reviewsResult, templateOptions] = await Promise.all([
      getMoksilgiVersions(plan.id),
      getMyMoksilgiCoachReviews(plan.id),
      getActiveMoksilgiAreaTemplateOptions(),
    ]);
    areaTemplates = templateOptions;
    if (versionsResult.ok) {
      versions = versionsResult.data;
    }
    if (reviewsResult.ok) {
      coachReviews = reviewsResult.data;
    }
  }

  type VersionEntry = (typeof versions)[0] & { kind: "version" };
  type ReviewEntry = CoacheeReviewItem & { kind: "review" };
  type TimelineEntry = VersionEntry | ReviewEntry;
  const timelineEntries: TimelineEntry[] = [
    ...versions.map((v) => ({ ...v, kind: "version" as const })),
    ...coachReviews.map((r) => ({ ...r, kind: "review" as const })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const TIMELINE_VISIBLE = 5;
  const visibleTimeline = timelineEntries.slice(0, TIMELINE_VISIBLE);
  const hiddenTimeline = timelineEntries.slice(TIMELINE_VISIBLE);
  const submitCount = versions.filter((v) => v.version_type === "submitted").length;
  const approvedReview = coachReviews.find(
    (r) => r.review_status === "approved" || r.review_status === "confirmed",
  );

  const editSection = normalizeEditSection(resolvedSearchParams.edit);
  const printYear = new Date().getFullYear();

  const coreValues = result.ok
    ? coreValuesFromPlan(result.data.plan, result.data.defaultCoreValues)
    : [];
  const completedSections = result.ok
    ? [
        isBasicComplete(result.data.plan),
        isMissionComplete(result.data.plan),
        isVisionComplete(result.data.plan),
        isCoreComplete(coreValues),
        isGoalComplete(result.data.plan),
        isStrategyComplete(result.data.detailGoals),
      ].filter(Boolean).length
    : 0;

  return (
    <main className="print-root print-coachee min-h-screen bg-surface-app px-4 py-5 pb-96 text-ink-base print:px-2 print:py-2 print:pb-0 print:bg-white">
      <CoacheePrintStyles />
      <MoksilgiAppBar
        actions={
          <>
            <PrintPageButton
              fileName={`moksilgi-my-record-${printYear}`}
              pageMargin="12mm 14mm"
              label={
                (
                  <I18nText
                    k="myCoaching.moksilgi.printMyMoksilgi"
                    fallback="내 목실기 출력"
                  />
                ) as unknown as string
              }
            />
          </>
        }
      />

      <section className="mx-auto w-full max-w-md space-y-4 print:max-w-none">
        <Card className="border-line-base bg-surface-card print:hidden">
          <CardContent className="space-y-2 p-4">
            <Badge tone="info">
              <I18nText k="myCoaching.moksilgi.badge" fallback="목실기 작성" />
            </Badge>
            <h2 className="text-xl font-semibold text-ink-strong">
              <I18nText k="myCoaching.moksilgi.title" fallback="목표와 실행전략 기획안" />
            </h2>
            <p className="text-base text-ink-base">
              <I18nText k="myCoaching.moksilgi.subtitle" fallback="목실기와 체크리스트" />
            </p>
            <p className="text-sm text-ink-muted">
              <I18nText
                k="myCoaching.moksilgi.description"
                fallback="사명선언서, 비전, 핵심가치, 목표와 실행전략을 작성합니다."
              />
            </p>
          </CardContent>
        </Card>

        {!result.ok && result.error.code === "PROFILE_NOT_FOUND" ? (
          <Card className="border-line-base bg-surface-card">
            <CardContent className="space-y-3 p-4">
              <p className="text-sm text-ink-base">
                <I18nText k="dashboard.noProfile" fallback="아직 프로필이 생성되지 않았습니다." />
              </p>
              <Link
                className="text-sm font-medium text-brand-600 underline"
                href="/profile"
              >
                <I18nText k="myCoaching.viewProfile" fallback="프로필 보기" />
              </Link>
            </CardContent>
          </Card>
        ) : !result.ok ? (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="p-4 text-sm text-red-700">
              <I18nText k="myCoaching.moksilgi.loadFailed" fallback="지금 목실기를 불러올 수 없습니다." />
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="print-report-title print-only">
              <h1>
                <I18nText
                  k="myCoaching.moksilgi.reportTitle"
                  fallback="목표와 실행전략 기획안"
                />
              </h1>
              {result.data.plan && hasText(result.data.plan.author_name) ? (
                <p>
                  <I18nText
                    k="myCoaching.moksilgi.form.author"
                    fallback="작성자"
                  />
                  : {result.data.plan.author_name}
                </p>
              ) : null}
              {result.data.plan &&
              hasText(result.data.plan.period_start) &&
              hasText(result.data.plan.period_end) ? (
                <p>
                  <I18nText
                    k="myCoaching.moksilgi.printPeriod"
                    fallback="기간"
                  />
                  : {result.data.plan.period_start} ~{" "}
                  {result.data.plan.period_end}
                </p>
              ) : null}
              <p>
                <I18nText k="myCoaching.moksilgi.printYear" fallback="출력 연도" />
                : {printYear}
              </p>
              <p>
                <I18nText k="myCoaching.moksilgi.generatedAt" fallback="생성일" />
                : {new Date().toLocaleDateString("ko-KR")}
              </p>
            </div>

            <MoksilgiPrintSummary
              areas={result.data.areas}
              coreValues={coreValues}
              detailGoals={result.data.detailGoals}
              plan={result.data.plan}
            />

            {saved === "submitted" ? (
              <Card className="print-hidden border-blue-200 bg-blue-50">
                <CardContent className="p-4 text-sm text-blue-900">
                  코치에게 제출되었습니다. 코치가 검토 후 피드백을 남겨드립니다.
                </CardContent>
              </Card>
            ) : saved ? (
              <Card className="print-hidden border-emerald-200 bg-emerald-50">
                <CardContent className="p-4 text-sm text-emerald-900">
                  <I18nText k="myCoaching.moksilgi.saved" fallback="저장되었습니다." />
                </CardContent>
              </Card>
            ) : null}
            {error === "submit" ? (
              <Card className="print-hidden border-red-200 bg-red-50">
                <CardContent className="p-4 text-sm text-red-700">
                  제출할 수 없습니다. 잠시 후 다시 시도해 주세요.
                </CardContent>
              </Card>
            ) : error ? (
              <Card className="print-hidden border-red-200 bg-red-50">
                <CardContent className="p-4 text-sm text-red-700">
                  <I18nText
                    k="myCoaching.moksilgi.saveFailed"
                    fallback="저장할 수 없습니다. 입력값을 확인해 주세요."
                  />
                </CardContent>
              </Card>
            ) : null}

            <div className="print-hidden">
              <MoksilgiProgressCard completedCount={completedSections} totalCount={6} />
              <MoksilgiSectionNav items={[...SECTION_NAV]} />

              <PlanForm
                coreValues={coreValues}
                editSection={editSection}
                plan={result.data.plan}
              />

              <section className="space-y-3" id="section-strategy">
              <Card className="border-line-base bg-surface-card">
                <CardContent className="space-y-3 p-4">
                  <h2 className="text-base font-semibold text-ink-base">
                    <I18nText
                      k="myCoaching.moksilgi.actionStrategyTitle"
                      fallback="Ⅴ. 목표에 따른 실행전략 기획안"
                    />
                  </h2>
                  <p className="rounded-control border border-line-soft bg-surface-sunken p-3 text-sm text-ink-muted">
                    세부 목표를 저장하면{" "}
                    <a
                      className="font-medium text-brand-600 underline"
                      href="/my-coaching/moksilgi/monthly"
                    >
                      월별 체크리스트
                    </a>
                    에서 매일 실행을 체크하고 달성률을 확인할 수 있습니다.
                  </p>
                  {saved === "area-template" ? (
                    <p className="rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                      영역 양식을 적용했습니다. 아래 목표 영역 이름을 확인하세요.
                    </p>
                  ) : null}
                  {error === "area-template" ? (
                    <p className="rounded-control border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                      영역 양식을 적용하지 못했습니다. 잠시 후 다시 시도하세요.
                    </p>
                  ) : null}
                  {saved === "area-hide" || saved === "area-show" ? (
                    <p className="rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                      {saved === "area-hide"
                        ? "목표 영역을 숨겼습니다. 성취율은 남은 영역만으로 계산됩니다."
                        : "숨긴 목표 영역을 다시 보이게 했습니다."}
                    </p>
                  ) : null}
                  {error === "area-visibility" ? (
                    <p className="rounded-control border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                      목표 영역을 바꾸지 못했습니다. 세부 목표가 있는 영역은 숨길 수 없고, 영역은 하나 이상 남아 있어야 합니다.
                    </p>
                  ) : null}
                  {result.data.plan && result.data.hiddenAreas.length > 0 ? (
                    <div className="space-y-2 rounded-control border border-line-soft bg-surface-sunken p-3">
                      <p className="text-sm font-medium text-ink-base">사용 안 하는 영역</p>
                      {result.data.hiddenAreas.map((area) => (
                        <form
                          action={setAreaVisibilityAction}
                          className="flex flex-wrap items-center justify-between gap-2"
                          key={area.id}
                        >
                          <input name="plan_id" type="hidden" value={result.data.plan?.id ?? ""} />
                          <input name="area_key" type="hidden" value={area.area_key} />
                          <input name="mode" type="hidden" value="show" />
                          <span className="text-sm text-ink-muted">
                            목표 {area.sort_order}: {area.area_title}
                          </span>
                          <Button size="sm" type="submit" variant="secondary">
                            다시 보이기
                          </Button>
                        </form>
                      ))}
                    </div>
                  ) : null}
                  {result.data.plan && areaTemplates.length > 0 ? (
                    <details className="rounded-control border border-line-base bg-surface-app">
                      <summary className="cursor-pointer px-3 py-2.5 text-sm font-medium text-ink-base">
                        영역 양식으로 한 번에 바꾸기
                        <span className="ml-2 text-xs font-normal text-ink-muted">
                          목회코칭 등 자체 영역을 쓰는 경우
                        </span>
                      </summary>
                      <form
                        action={applyAreaTemplateAction}
                        className="space-y-3 border-t border-line-soft px-3 py-3"
                      >
                        <input name="plan_id" type="hidden" value={result.data.plan.id} />
                        <fieldset className="space-y-2">
                          <legend className="sr-only">적용할 영역 양식</legend>
                          {areaTemplates.map((template, index) => (
                            <label
                              className="flex cursor-pointer items-start gap-2 rounded-control border border-line-soft bg-surface-card p-3 text-sm"
                              key={template.id}
                            >
                              <input
                                className="mt-1"
                                defaultChecked={index === 0}
                                name="template_id"
                                type="radio"
                                value={template.id}
                              />
                              <span className="min-w-0">
                                <span className="block font-medium text-ink-base">{template.name}</span>
                                <span className="mt-0.5 block text-xs text-ink-muted">
                                  {template.areas
                                    .map((area, areaIndex) => `목표 ${areaIndex + 1}: ${area.title}`)
                                    .join(" · ")}
                                </span>
                                {template.description ? (
                                  <span className="mt-0.5 block text-xs text-ink-faint">
                                    {template.description}
                                  </span>
                                ) : null}
                              </span>
                            </label>
                          ))}
                        </fieldset>
                        <p className="text-xs leading-5 text-ink-muted">
                          목표 영역 이름과 설명만 바뀝니다. 이미 적은 세부 목표와 기록은 그대로 남습니다.
                          양식에 없는 칸은 세부 목표가 없으면 숨겨지고(사용 안 함), 세부 목표가 있으면
                          기본 이름(영적/지적/육체적/사회적)으로 남습니다.
                        </p>
                        <div className="flex justify-end">
                          <ConfirmSubmitButton
                            confirmDescription="목표 영역 이름과 설명이 양식대로 바뀝니다. 세부 목표와 기록은 그대로 남습니다."
                            confirmTitle="이 양식을 적용할까요?"
                            icon="check"
                          >
                            양식 적용
                          </ConfirmSubmitButton>
                        </div>
                      </form>
                    </details>
                  ) : null}
                  {!result.data.plan ? (
                    <p className="text-sm text-ink-base">
                      <I18nText
                        k="myCoaching.moksilgi.saveBasicInfoFirst"
                        fallback="기본 정보를 먼저 저장하면 목표 영역과 세부 목표를 작성할 수 있습니다."
                      />
                    </p>
                  ) : null}
                </CardContent>
              </Card>

              {result.data.plan ? (
                <div className="space-y-3">
                  {result.data.areas.map((area) => {
                    const detailGoals = result.data.detailGoals.filter(
                      (goal) => goal.area_id === area.id,
                    );
                    const plan = result.data.plan;

                    if (!plan) {
                      return null;
                    }

                    const isOpenArea = openAreaId === area.id;
                    // 직접 정한 영역 이름은 번역 문구 대신 저장된 이름을 그대로 보인다.
                    const isCustomArea = isCustomMoksilgiArea(area);

                    return (
                      <div className="scroll-mt-20" id={areaAnchorId(area.id)} key={area.id}>
                      <MoksilgiAreaCard
                        areaKey={area.area_key}
                        areaSubtitle={
                          isCustomArea ? (
                            area.area_subtitle ?? ""
                          ) : (
                            <I18nText
                              k={AREA_TRANSLATION_KEY_BY_AREA_KEY[area.area_key].subtitle}
                              fallback={area.area_subtitle ?? ""}
                            />
                          )
                        }
                        areaTitle={
                          isCustomArea ? (
                            `목표 ${area.sort_order}: ${area.area_title}`
                          ) : (
                            <I18nText
                              k={AREA_TRANSLATION_KEY_BY_AREA_KEY[area.area_key].title}
                              fallback={`목표 ${area.sort_order}: ${area.area_title}`}
                            />
                          )
                        }
                        customLabel={isCustomArea}
                        defaultOpen={isOpenArea}
                        detailGoalCount={detailGoals.length}
                      >
                        {isOpenArea && saved === "area-label" ? (
                          <p className="rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                            목표 영역 이름이 저장되었습니다.
                          </p>
                        ) : null}
                        {isOpenArea && error === "area-label" ? (
                          <p className="rounded-control border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            목표 영역 이름을 저장하지 못했습니다. 영역 이름을 비워 두지 않았는지(40자 이하) 확인한 뒤 다시 저장하세요.
                          </p>
                        ) : null}
                        <details
                          className="rounded-card border border-line-base bg-surface-app"
                          open={isOpenArea && error === "area-label"}
                        >
                          <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink-base">
                            영역 이름 바꾸기
                            <span className="ml-2 text-xs font-normal text-ink-muted">
                              예: 개인전도, 팀전도, 전도행사
                            </span>
                          </summary>
                          <form
                            action={saveAreaLabelAction}
                            className="space-y-3 border-t border-line-soft px-4 py-3"
                          >
                            <input name="plan_id" type="hidden" value={plan.id} />
                            <input name="area_id" type="hidden" value={area.id} />
                            <TextInput
                              helpText="코칭 주제에 맞게 영역 이름을 정할 수 있습니다. 성취율 계산은 그대로 유지됩니다."
                              label="영역 이름"
                              maxLength={40}
                              name="area_title"
                              value={area.area_title}
                            />
                            <TextInput
                              label="영역 설명 (선택)"
                              maxLength={200}
                              name="area_subtitle"
                              value={area.area_subtitle}
                            />
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {isCustomArea ? (
                                <Button name="reset" size="sm" type="submit" value="1" variant="secondary">
                                  기본 이름으로 되돌리기
                                </Button>
                              ) : null}
                              <Button size="sm" type="submit" variant="primary">
                                영역 이름 저장
                              </Button>
                            </div>
                          </form>
                        </details>
                        {detailGoals.length === 0 && result.data.areas.length > 1 ? (
                          <form
                            action={setAreaVisibilityAction}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-dashed border-line-base px-4 py-3"
                          >
                            <input name="plan_id" type="hidden" value={plan.id} />
                            <input name="area_key" type="hidden" value={area.area_key} />
                            <input name="mode" type="hidden" value="hide" />
                            <p className="min-w-0 flex-1 text-xs leading-5 text-ink-muted">
                              이 영역을 쓰지 않는다면 숨길 수 있습니다. 숨긴 영역은 성취율 계산에서 빠지고, 위
                              &quot;사용 안 하는 영역&quot;에서 언제든 다시 보이게 할 수 있습니다.
                            </p>
                            <ConfirmSubmitButton
                              confirmDescription="이 목표 영역이 작성 화면에서 사라집니다. 세부 목표가 없는 영역이라 기록은 바뀌지 않습니다."
                              confirmTitle="이 영역을 사용 안 함으로 바꿀까요?"
                            >
                              이 영역 사용 안 함
                            </ConfirmSubmitButton>
                          </form>
                        ) : null}
                        {isOpenArea && (saved === "detail" || saved === "detail-delete") ? (
                          <p className="rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                            {saved === "detail"
                              ? "이 영역의 세부 목표가 모두 저장되었습니다. 더 고칠 내용이 없으면 아래 \"완료\"를 누르세요."
                              : "세부 목표가 삭제되었습니다."}
                          </p>
                        ) : null}
                        {isOpenArea &&
                        (error === "detail" || error === "detail-empty" || error === "detail-delete") ? (
                          <p className="rounded-control border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {error === "detail"
                              ? detailSaveFailed > 0 && detailSaveTotal > 0
                                ? `세부 목표 ${detailSaveTotal}개 중 ${detailSaveFailed}개를 저장하지 못했습니다. 제목이 비어 있지 않은지 등 입력 내용을 확인한 뒤 다시 저장하세요.`
                                : "세부 목표를 저장하지 못했습니다. 입력 내용을 확인한 뒤 다시 시도하세요."
                              : error === "detail-empty"
                                ? "저장할 세부 목표 내용이 없습니다."
                                : "세부 목표를 삭제하지 못했습니다. 다시 시도하세요."}
                          </p>
                        ) : null}
                        {detailGoals.length > 0 ? (
                          <div className="grid gap-3">
                            {detailGoals.map((goal) => (
                              <div
                                className="scroll-mt-20 rounded-card border border-line-base bg-surface-app p-4"
                                id={goalAnchorId(goal.id)}
                                key={goal.id}
                              >
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                  <div>
                                    <p className="font-semibold text-ink-base">
                                      {goal.title}
                                    </p>
                                    <p className="mt-2 whitespace-pre-wrap text-sm text-ink-muted">
                                      {displayValue(goal.description)}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge tone="neutral">
                                      {measurementLabel(goal.measurement_type)}
                                    </Badge>
                                    <form action={deleteDetailGoalAction}>
                                      <input name="plan_id" type="hidden" value={plan.id} />
                                      <input name="area_id" type="hidden" value={area.id} />
                                      <input name="detail_goal_id" type="hidden" value={goal.id} />
                                      <ConfirmSubmitButton
                                        className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:border-red-300 hover:bg-red-100"
                                        confirmDescription={`"${goal.title}" 세부 목표를 삭제합니다. 이 작업은 되돌릴 수 없습니다.`}
                                        confirmTitle="세부 목표를 삭제하시겠습니까?"
                                        icon="delete"
                                      >
                                        삭제
                                      </ConfirmSubmitButton>
                                    </form>
                                  </div>
                                </div>
                                <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                                  <div>
                                    <dt className="font-medium text-ink-muted">
                                      <I18nText k="myCoaching.moksilgi.detailGoal.yearlyTarget" fallback="기간 목표량" />
                                    </dt>
                                    <dd>{displayValue(goal.annual_target)}</dd>
                                  </div>
                                  <div>
                                    <dt className="font-medium text-ink-muted">
                                      <I18nText k="myCoaching.moksilgi.detailGoal.monthlyTarget" fallback="월 목표량" />
                                    </dt>
                                    <dd>{displayValue(goal.monthly_target)}</dd>
                                  </div>
                                  <div>
                                    <dt className="font-medium text-ink-muted">
                                      <I18nText k="myCoaching.moksilgi.detailGoal.unit" fallback="단위" />
                                    </dt>
                                    <dd>{displayValue(goal.unit)}</dd>
                                  </div>
                                </dl>
                                <DetailGoalForm area={area} detailGoal={goal} />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm text-ink-muted">
                            <I18nText k="myCoaching.moksilgi.noDetailGoals" fallback="아직 세부 목표가 없습니다." />
                          </p>
                        )}

                        <div className="scroll-mt-20" id={newGoalAnchorId(area.id)}>
                          {detailGoals.length > 0 ? (
                            <p className="text-sm font-medium text-ink-base">
                              세부 목표 추가
                            </p>
                          ) : null}
                          <DetailGoalForm area={area} />
                        </div>

                        <form
                          action={saveAreaDetailGoalsAction}
                          className="flex flex-wrap items-center justify-end gap-3 border-t border-line-soft pt-3"
                          id={areaFormId(area.id)}
                        >
                          <input name="plan_id" type="hidden" value={plan.id} />
                          <input name="area_id" type="hidden" value={area.id} />
                          <p className="text-xs text-ink-muted">
                            이 영역의 세부 목표를 한 번에 저장합니다. &quot;세부 목표 추가&quot; 칸에 입력한 내용도 함께 저장됩니다. 저장하지 않은 입력 내용은 &quot;완료&quot;를 누르면 사라집니다.
                          </p>
                          <MoksilgiMonthlyAreaSaveButton />
                          <a
                            className="inline-flex items-center justify-center rounded-control border border-line-base bg-surface-card px-4 py-2 text-sm font-medium text-ink-base hover:bg-surface-app"
                            href={`/my-coaching/moksilgi?closed=${closeToken}#${areaAnchorId(area.id)}`}
                          >
                            완료
                          </a>
                        </form>
                      </MoksilgiAreaCard>
                      </div>
                    );
                  })}
                </div>
              ) : null}
              </section>

              {timelineEntries.length > 0 ? (
                <section className="mt-4 space-y-3" id="section-history">
                  <Card className="border-line-base bg-surface-card">
                    <CardContent className="space-y-4 p-4">
                      <h2 className="text-base font-semibold text-ink-base">활동 이력</h2>

                      {/* 요약 통계 */}
                      {plan ? (
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-control border border-line-soft bg-surface-app p-3">
                            <p className="text-xs text-ink-muted">현재 상태</p>
                            <div className="mt-1.5">
                              <Badge
                                tone={
                                  plan.version_type === "submitted"
                                    ? "info"
                                    : plan.version_type === "review_requested"
                                      ? "warning"
                                      : plan.version_type === "approved"
                                        ? "success"
                                        : "neutral"
                                }
                              >
                                {plan.version_type === "submitted"
                                  ? "코치 검토 대기"
                                  : plan.version_type === "review_requested"
                                    ? "보완 요청"
                                    : plan.version_type === "approved"
                                      ? "코치 승인"
                                      : "작성 중"}
                              </Badge>
                            </div>
                          </div>
                          <div className="rounded-control border border-line-soft bg-surface-app p-3">
                            <p className="text-xs text-ink-muted">총 제출 횟수</p>
                            <p className="mt-1.5 text-base font-semibold text-ink-base">
                              {submitCount}회
                            </p>
                          </div>
                        </div>
                      ) : null}

                      {/* 승인 배너 */}
                      {plan && plan.version_type === "approved" ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                          <Badge tone="success">승인 완료</Badge>
                          <span className="text-sm font-medium text-emerald-800">
                            코치가 승인한 목실기입니다.
                          </span>
                          {approvedReview ? (
                            <span className="ml-auto text-xs text-emerald-600">
                              {new Date(approvedReview.created_at).toLocaleDateString("ko-KR")}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {/* 타임라인 */}
                      <div>
                        <h3 className="mb-3 text-xs font-medium text-ink-muted">최근 활동</h3>
                        <ul>
                          {visibleTimeline.map((entry, idx) => {
                            const isLast =
                              idx === visibleTimeline.length - 1 && hiddenTimeline.length === 0;
                            if (entry.kind === "version") {
                              const dotBg =
                                entry.version_type === "submitted"
                                  ? "bg-blue-400"
                                  : entry.version_type === "review_requested"
                                    ? "bg-amber-400"
                                    : entry.is_approved
                                      ? "bg-emerald-400"
                                      : "bg-zinc-300";
                              const tone =
                                entry.version_type === "submitted"
                                  ? ("info" as const)
                                  : entry.version_type === "review_requested"
                                    ? ("warning" as const)
                                    : entry.is_approved
                                      ? ("success" as const)
                                      : ("neutral" as const);
                              return (
                                <li className="flex gap-3 py-2" key={entry.id}>
                                  <div className="flex flex-col items-center">
                                    <span
                                      className={`mt-1 h-2 w-2 flex-shrink-0 rounded-full ${dotBg}`}
                                    />
                                    {!isLast && (
                                      <span className="mt-1 w-px flex-1 bg-line-soft" />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1 pb-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Badge tone={tone}>v{entry.version_number}</Badge>
                                      <span className="text-xs text-ink-base">
                                        {MOKSILGI_VERSION_TYPE_LABELS[entry.version_type] ??
                                          entry.version_type}
                                      </span>
                                      <span className="text-xs text-ink-faint">
                                        {new Date(entry.created_at).toLocaleDateString("ko-KR")}
                                      </span>
                                    </div>
                                    {entry.change_reason ? (
                                      <p className="mt-0.5 text-xs text-ink-muted">
                                        {entry.change_reason}
                                      </p>
                                    ) : null}
                                  </div>
                                </li>
                              );
                            }
                            const reviewTone =
                              entry.review_status === "approved" ||
                              entry.review_status === "confirmed"
                                ? ("success" as const)
                                : entry.review_status === "changes_requested"
                                  ? ("warning" as const)
                                  : ("info" as const);
                            const reviewDot =
                              entry.review_status === "approved" ||
                              entry.review_status === "confirmed"
                                ? "bg-emerald-500"
                                : entry.review_status === "changes_requested"
                                  ? "bg-amber-500"
                                  : "bg-blue-500";
                            const reviewLabel =
                              entry.review_status === "approved"
                                ? "코치 승인"
                                : entry.review_status === "confirmed"
                                  ? "확인 완료"
                                  : entry.review_status === "changes_requested"
                                    ? "보완 요청"
                                    : "코치 검토 중";
                            return (
                              <li className="flex gap-3 py-2" key={entry.id}>
                                <div className="flex flex-col items-center">
                                  <span
                                    className={`mt-1 h-2 w-2 flex-shrink-0 rounded-full ${reviewDot}`}
                                  />
                                  {!isLast && (
                                    <span className="mt-1 w-px flex-1 bg-line-soft" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1 pb-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge tone={reviewTone}>{reviewLabel}</Badge>
                                    <span className="text-xs text-ink-muted">코치 피드백</span>
                                    <span className="text-xs text-ink-faint">
                                      {new Date(entry.created_at).toLocaleDateString("ko-KR")}
                                    </span>
                                  </div>
                                  {entry.feedback_content ? (
                                    <p className="mt-0.5 text-xs text-ink-muted">
                                      {entry.feedback_content.length > 80
                                        ? `${entry.feedback_content.slice(0, 80)}…`
                                        : entry.feedback_content}
                                    </p>
                                  ) : null}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                        {hiddenTimeline.length > 0 ? (
                          <details className="mt-1">
                            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-control px-2 py-1.5 text-xs text-ink-muted hover:bg-surface-app">
                              이전 이력 {hiddenTimeline.length}개 더 보기
                            </summary>
                            <ul className="mt-1">
                              {hiddenTimeline.map((entry, idx) => {
                                const isLast = idx === hiddenTimeline.length - 1;
                                if (entry.kind === "version") {
                                  const dotBg =
                                    entry.version_type === "submitted"
                                      ? "bg-blue-400"
                                      : entry.version_type === "review_requested"
                                        ? "bg-amber-400"
                                        : entry.is_approved
                                          ? "bg-emerald-400"
                                          : "bg-zinc-300";
                                  const tone =
                                    entry.version_type === "submitted"
                                      ? ("info" as const)
                                      : entry.version_type === "review_requested"
                                        ? ("warning" as const)
                                        : entry.is_approved
                                          ? ("success" as const)
                                          : ("neutral" as const);
                                  return (
                                    <li className="flex gap-3 py-2" key={entry.id}>
                                      <div className="flex flex-col items-center">
                                        <span
                                          className={`mt-1 h-2 w-2 flex-shrink-0 rounded-full ${dotBg}`}
                                        />
                                        {!isLast && (
                                          <span className="mt-1 w-px flex-1 bg-line-soft" />
                                        )}
                                      </div>
                                      <div className="min-w-0 flex-1 pb-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <Badge tone={tone}>v{entry.version_number}</Badge>
                                          <span className="text-xs text-ink-base">
                                            {MOKSILGI_VERSION_TYPE_LABELS[entry.version_type] ??
                                              entry.version_type}
                                          </span>
                                          <span className="text-xs text-ink-faint">
                                            {new Date(entry.created_at).toLocaleDateString(
                                              "ko-KR",
                                            )}
                                          </span>
                                        </div>
                                        {entry.change_reason ? (
                                          <p className="mt-0.5 text-xs text-ink-muted">
                                            {entry.change_reason}
                                          </p>
                                        ) : null}
                                      </div>
                                    </li>
                                  );
                                }
                                const reviewTone =
                                  entry.review_status === "approved" ||
                                  entry.review_status === "confirmed"
                                    ? ("success" as const)
                                    : entry.review_status === "changes_requested"
                                      ? ("warning" as const)
                                      : ("info" as const);
                                const reviewDot =
                                  entry.review_status === "approved" ||
                                  entry.review_status === "confirmed"
                                    ? "bg-emerald-500"
                                    : entry.review_status === "changes_requested"
                                      ? "bg-amber-500"
                                      : "bg-blue-500";
                                const reviewLabel =
                                  entry.review_status === "approved"
                                    ? "코치 승인"
                                    : entry.review_status === "confirmed"
                                      ? "확인 완료"
                                      : entry.review_status === "changes_requested"
                                        ? "보완 요청"
                                        : "코치 검토 중";
                                return (
                                  <li className="flex gap-3 py-2" key={entry.id}>
                                    <div className="flex flex-col items-center">
                                      <span
                                        className={`mt-1 h-2 w-2 flex-shrink-0 rounded-full ${reviewDot}`}
                                      />
                                      {!isLast && (
                                        <span className="mt-1 w-px flex-1 bg-line-soft" />
                                      )}
                                    </div>
                                    <div className="min-w-0 flex-1 pb-2">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <Badge tone={reviewTone}>{reviewLabel}</Badge>
                                        <span className="text-xs text-ink-muted">코치 피드백</span>
                                        <span className="text-xs text-ink-faint">
                                          {new Date(entry.created_at).toLocaleDateString("ko-KR")}
                                        </span>
                                      </div>
                                      {entry.feedback_content ? (
                                        <p className="mt-0.5 text-xs text-ink-muted">
                                          {entry.feedback_content.length > 80
                                            ? `${entry.feedback_content.slice(0, 80)}…`
                                            : entry.feedback_content}
                                        </p>
                                      ) : null}
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </details>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                </section>
              ) : null}
            </div>

            <div className="print:hidden fixed inset-x-0 bottom-20 z-20 mx-auto max-w-md px-4">
              <div className="space-y-2">
                <MoksilgiPastePanel />
                <div className="flex gap-2 rounded-xl border border-line-base bg-surface-card p-3 shadow-lg">
                  <Button className="flex-1" form="moksilgi-plan-form" type="submit" variant="primary">
                    <I18nText k="myCoaching.moksilgi.saveBasicInfo" fallback="기본 정보 저장" />
                  </Button>
                  <PrintPageButton
                    fileName={`moksilgi-my-record-${printYear}`}
                    pageMargin="12mm 14mm"
                    label={
                      (
                        <I18nText
                          k="myCoaching.moksilgi.printMyMoksilgi"
                          fallback="내 목실기 출력"
                        />
                      ) as unknown as string
                    }
                  />
                </div>
                {plan ? (
                  plan.version_type === "submitted" ? (
                    <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-center text-sm text-blue-800">
                      코치 검토 대기 중
                    </div>
                  ) : plan.version_type === "review_requested" ? (
                    <div className="space-y-2">
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                        코치가 보완을 요청했습니다. 내용을 수정한 뒤 재제출하세요.
                      </div>
                      <form action={submitToCoachAction}>
                        <input name="plan_id" type="hidden" value={plan.id} />
                        <Button className="w-full" type="submit" variant="secondary">
                          보완 후 재제출
                        </Button>
                      </form>
                    </div>
                  ) : plan.version_type === "approved" ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-sm text-emerald-800">
                      코치가 승인한 목실기입니다.
                    </div>
                  ) : (
                    <form action={submitToCoachAction}>
                      <input name="plan_id" type="hidden" value={plan.id} />
                      <Button className="w-full" type="submit" variant="secondary">
                        코치에게 제출
                      </Button>
                    </form>
                  )
                ) : null}
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
