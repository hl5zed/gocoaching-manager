import { redirect } from "next/navigation";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { PageHeader } from "@/components/layout";
import { Badge, Button, Card, CardContent } from "@/components/ui";
import {
  deleteMoksilgiAreaTemplate,
  getMoksilgiAreaTemplates,
  MOKSILGI_AREA_TEMPLATE_AREA_SUBTITLE_MAX_LENGTH,
  MOKSILGI_AREA_TEMPLATE_AREA_TITLE_MAX_LENGTH,
  MOKSILGI_AREA_TEMPLATE_DESCRIPTION_MAX_LENGTH,
  MOKSILGI_AREA_TEMPLATE_MAX_AREAS,
  MOKSILGI_AREA_TEMPLATE_NAME_MAX_LENGTH,
  saveMoksilgiAreaTemplate,
  type MoksilgiAreaTemplate,
} from "@/lib/api/admin/moksilgi-templates";
import { requireSuperAdmin } from "@/lib/auth/requireSuperAdmin";

const PAGE_PATH = "/admin/settings/moksilgi-templates";
const DEFAULT_AREA_SLOT_LABELS = ["영적 성장", "지적 성장", "육체적 성장", "사회적 성장"] as const;

const LABEL_CLASS = "block text-sm font-medium text-ink-base";
const INPUT_CLASS =
  "mt-1 w-full rounded-control border border-line-base bg-surface-card px-3 py-2 text-sm text-ink-strong focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";

function formString(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function resultUrl(key: "saved" | "error", value: string) {
  return `${PAGE_PATH}?${key}=${encodeURIComponent(value)}`;
}

// 서버 액션은 외부에서도 호출될 수 있으므로 액션마다 최고 관리자 권한을 다시 확인한다.
async function saveTemplateAction(formData: FormData) {
  "use server";

  const admin = await requireSuperAdmin();
  const templateId = formString(formData, "template_id").trim();
  const areas = Array.from({ length: MOKSILGI_AREA_TEMPLATE_MAX_AREAS }, (_, index) => ({
    title: formString(formData, `area_${index + 1}_title`),
    subtitle: formString(formData, `area_${index + 1}_subtitle`),
  }));

  const { error } = await saveMoksilgiAreaTemplate(
    {
      id: templateId.length > 0 ? templateId : null,
      name: formString(formData, "name"),
      description: formString(formData, "description"),
      areas,
      isActive: formString(formData, "is_active") === "on",
    },
    admin.profile.id,
  );

  if (error) {
    redirect(resultUrl("error", error));
  }

  redirect(resultUrl("saved", templateId.length > 0 ? "updated" : "created"));
}

async function deleteTemplateAction(formData: FormData) {
  "use server";

  const admin = await requireSuperAdmin();
  const { error } = await deleteMoksilgiAreaTemplate(
    formString(formData, "template_id"),
    admin.profile.id,
  );

  if (error) {
    redirect(resultUrl("error", error));
  }

  redirect(resultUrl("saved", "deleted"));
}

const SAVED_MESSAGES: Record<string, string> = {
  created: "새 양식을 만들었습니다.",
  updated: "양식을 저장했습니다.",
  deleted: "양식을 삭제했습니다.",
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function TemplateFields({ template }: { template: MoksilgiAreaTemplate | null }) {
  return (
    <div className="space-y-4">
      {template ? <input name="template_id" type="hidden" value={template.id} /> : null}

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className={LABEL_CLASS}>양식 이름</span>
          <input
            className={INPUT_CLASS}
            defaultValue={template?.name ?? ""}
            maxLength={MOKSILGI_AREA_TEMPLATE_NAME_MAX_LENGTH}
            name="name"
            placeholder="예: 전도시스템 구축 코칭"
            required
          />
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>양식 설명 (선택)</span>
          <input
            className={INPUT_CLASS}
            defaultValue={template?.description ?? ""}
            maxLength={MOKSILGI_AREA_TEMPLATE_DESCRIPTION_MAX_LENGTH}
            name="description"
            placeholder="예: 개인·팀·행사 전도로 목표를 나누는 목회코칭용"
          />
        </label>
      </div>

      <div className="space-y-3">
        <p className="text-sm font-medium text-ink-base">
          영역 이름{" "}
          <span className="font-normal text-ink-muted">
            (최대 {MOKSILGI_AREA_TEMPLATE_MAX_AREAS}개, 목표 1부터 빈칸 없이 적어 주세요. 쓰지 않는 칸은 비워 두면 됩니다)
          </span>
        </p>
        {DEFAULT_AREA_SLOT_LABELS.map((slotLabel, index) => {
          const area = template?.areas[index];
          return (
            <div
              className="grid gap-3 rounded-control border border-line-soft bg-surface-app p-3 md:grid-cols-[8rem_1fr_1.5fr]"
              key={slotLabel}
            >
              <p className="text-xs text-ink-muted md:pt-7">
                목표 {index + 1}
                <span className="block text-ink-faint">기본: {slotLabel}</span>
              </p>
              <label className="block">
                <span className={LABEL_CLASS}>이름</span>
                <input
                  className={INPUT_CLASS}
                  defaultValue={area?.title ?? ""}
                  maxLength={MOKSILGI_AREA_TEMPLATE_AREA_TITLE_MAX_LENGTH}
                  name={`area_${index + 1}_title`}
                  placeholder={index === 0 ? "예: 개인전도" : ""}
                />
              </label>
              <label className="block">
                <span className={LABEL_CLASS}>설명 (선택)</span>
                <input
                  className={INPUT_CLASS}
                  defaultValue={area?.subtitle ?? ""}
                  maxLength={MOKSILGI_AREA_TEMPLATE_AREA_SUBTITLE_MAX_LENGTH}
                  name={`area_${index + 1}_subtitle`}
                />
              </label>
            </div>
          );
        })}
      </div>

      <label className="flex items-center gap-2 text-sm text-ink-base">
        <input
          className="h-4 w-4"
          defaultChecked={template?.is_active ?? true}
          name="is_active"
          type="checkbox"
        />
        코치이에게 보이기 (끄면 코치이 선택 목록에서 빠집니다)
      </label>
    </div>
  );
}

export default async function AdminMoksilgiTemplatesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSuperAdmin();

  const params = searchParams ? await searchParams : {};
  const saved = firstParam(params.saved);
  const error = firstParam(params.error);
  const { templates, error: loadError } = await getMoksilgiAreaTemplates();

  return (
    <>
      <PageHeader
        backHref="/admin/settings"
        backLabel="소속·시스템 설정으로"
        description="목회코칭처럼 영적/지적/육체적/사회적 대신 자체 영역을 쓰는 과정을 위해 영역 이름 묶음을 만들어 둡니다. 영역 이름만 바뀌고 성취율 계산 방식은 그대로입니다."
        title="목실기 영역 양식"
      />

      {saved && SAVED_MESSAGES[saved] ? (
        <p className="mb-4 rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {SAVED_MESSAGES[saved]}
        </p>
      ) : null}
      {error ? (
        <p className="mb-4 rounded-control border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {loadError ? (
        <p className="mb-4 rounded-control border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {loadError}
        </p>
      ) : null}

      <div className="mb-6 rounded-control border border-line-base bg-surface-sunken px-4 py-3 text-sm leading-6 text-ink-muted">
        코치이가 목실기 작성 화면의 &quot;영역 양식으로 한 번에 바꾸기&quot;에서 양식을 고르면 목표
        1~4 칸의 이름이 양식대로 바뀝니다. 양식에 없는 칸은 세부 목표가 없으면 숨겨지고(사용 안 함),
        세부 목표가 있으면 기록을 지키기 위해 기본 이름으로 남습니다. 양식을 나중에
        고쳐도 이미 적용한 코치이의 이름은 바뀌지 않습니다. &quot;코치이에게 보이기&quot;를 켠 양식만
        선택 목록에 나옵니다.
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-ink-strong">
          등록된 양식 <span className="text-sm font-normal text-ink-muted">{templates.length}개</span>
        </h2>

        {templates.length === 0 ? (
          <p className="rounded-card border border-dashed border-line-base bg-surface-card px-4 py-6 text-center text-sm text-ink-muted">
            아직 만든 양식이 없습니다. 아래에서 첫 양식을 만들어 보세요.
          </p>
        ) : (
          templates.map((template) => (
            <Card className="border-line-base bg-surface-card" key={template.id}>
              <CardContent className="p-0">
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-4 py-4 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-ink-strong">{template.name}</p>
                        <Badge tone={template.is_active ? "success" : "neutral"}>
                          {template.is_active ? "코치이에게 보임" : "숨김"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-ink-muted">
                        {template.areas
                          .map((area, index) => `목표 ${index + 1}: ${area.title}`)
                          .join(" · ")}
                      </p>
                      {template.description ? (
                        <p className="mt-1 text-xs text-ink-faint">{template.description}</p>
                      ) : null}
                    </div>
                    <span className="text-sm font-medium text-brand-700 group-open:hidden">수정</span>
                    <span className="hidden text-sm font-medium text-ink-muted group-open:inline">닫기</span>
                  </summary>

                  <div className="border-t border-line-soft px-4 py-4">
                    <form action={saveTemplateAction} className="space-y-4">
                      <TemplateFields template={template} />
                      <div className="flex justify-end">
                        <Button size="sm" type="submit" variant="primary">
                          양식 저장
                        </Button>
                      </div>
                    </form>
                    <form
                      action={deleteTemplateAction}
                      className="mt-3 flex justify-end border-t border-line-soft pt-3"
                    >
                      <input name="template_id" type="hidden" value={template.id} />
                      <ConfirmSubmitButton
                        confirmDescription="양식만 삭제됩니다. 이미 이 양식을 적용한 코치이의 영역 이름은 그대로 남습니다."
                        confirmTitle={`"${template.name}" 양식을 삭제할까요?`}
                        icon="delete"
                      >
                        양식 삭제
                      </ConfirmSubmitButton>
                    </form>
                  </div>
                </details>
              </CardContent>
            </Card>
          ))
        )}
      </section>

      <section className="mt-8">
        <Card className="border-line-base bg-surface-card">
          <CardContent className="space-y-4 p-4">
            <h2 className="text-lg font-semibold text-ink-strong">새 양식 만들기</h2>
            <form action={saveTemplateAction} className="space-y-4">
              <TemplateFields template={null} />
              <div className="flex justify-end">
                <Button size="sm" type="submit" variant="primary">
                  양식 만들기
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </section>
    </>
  );
}
