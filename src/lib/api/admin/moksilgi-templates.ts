import { createSupabaseServiceClient } from "@/lib/supabase/service";

/**
 * 목실기 영역 양식(관리자가 미리 만들어 두는 영역 이름 묶음).
 *
 * - 새 테이블 없이 system_settings(global, key = moksilgi_area_templates)에 JSON으로 저장한다.
 * - 영역 이름·설명만 담는다. 내부 area_key와 성취율 계산은 바뀌지 않는다.
 * - 양식의 영역 순서대로 목실기 1~4번 칸(영적/지적/육체적/사회적 칸)의 이름이 바뀐다.
 */

export const MOKSILGI_AREA_TEMPLATES_KEY = "moksilgi_area_templates";
export const MOKSILGI_AREA_TEMPLATE_MAX_COUNT = 30;
export const MOKSILGI_AREA_TEMPLATE_MAX_AREAS = 4;
export const MOKSILGI_AREA_TEMPLATE_NAME_MAX_LENGTH = 40;
export const MOKSILGI_AREA_TEMPLATE_DESCRIPTION_MAX_LENGTH = 300;
export const MOKSILGI_AREA_TEMPLATE_AREA_TITLE_MAX_LENGTH = 40;
export const MOKSILGI_AREA_TEMPLATE_AREA_SUBTITLE_MAX_LENGTH = 200;

export type MoksilgiAreaTemplateArea = {
  title: string;
  subtitle: string | null;
};

export type MoksilgiAreaTemplate = {
  id: string;
  name: string;
  description: string | null;
  areas: MoksilgiAreaTemplateArea[];
  is_active: boolean;
  updated_at: string;
};

export type MoksilgiAreaTemplateInput = {
  id: string | null;
  name: string;
  description: string;
  areas: Array<{ title: string; subtitle: string }>;
  isActive: boolean;
};

type SettingError = { message: string } | null;

type SettingRow = {
  scope_type: "global";
  scope_id: null;
  key: typeof MOKSILGI_AREA_TEMPLATES_KEY;
  value: { templates: MoksilgiAreaTemplate[] };
  value_type: "json";
  description: string;
  updated_by: string;
  updated_at: string;
};

// system_settings는 생성된 DB 타입에 없으므로, 이 파일에서 쓰는 메서드만 좁게 정의한다.
type SettingsTable = {
  select: (columns: "value") => {
    eq: (column: "scope_type", value: "global") => {
      is: (column: "scope_id", value: null) => {
        eq: (column: "key", value: typeof MOKSILGI_AREA_TEMPLATES_KEY) => {
          maybeSingle: () => Promise<{ data: { value: unknown } | null; error: SettingError }>;
        };
      };
    };
  };
  upsert: (
    row: SettingRow,
    options: { onConflict: "scope_type,scope_id,key" },
  ) => Promise<{ error: SettingError }>;
};

type SettingsClient = { from: (table: "system_settings") => SettingsTable };

function settingsTable(): { table: SettingsTable | null; error: string | null } {
  const { client, error } = createSupabaseServiceClient();

  if (!client) {
    return { table: null, error: error ?? "Supabase service client is not configured." };
  }

  return {
    table: (client as unknown as SettingsClient).from("system_settings"),
    error: null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeTemplate(value: unknown): MoksilgiAreaTemplate | null {
  if (!isRecord(value)) {
    return null;
  }

  const id = textOrNull(value.id);
  const name = textOrNull(value.name);
  const rawAreas = Array.isArray(value.areas) ? value.areas : [];
  const areas = rawAreas
    .map((area): MoksilgiAreaTemplateArea | null => {
      if (!isRecord(area)) {
        return null;
      }

      const title = textOrNull(area.title);
      return title ? { title, subtitle: textOrNull(area.subtitle) } : null;
    })
    .filter((area): area is MoksilgiAreaTemplateArea => area !== null)
    .slice(0, MOKSILGI_AREA_TEMPLATE_MAX_AREAS);

  if (!id || !name || areas.length === 0) {
    return null;
  }

  return {
    id,
    name,
    description: textOrNull(value.description),
    areas,
    is_active: value.is_active !== false,
    updated_at: typeof value.updated_at === "string" ? value.updated_at : "",
  };
}

function normalizeTemplates(value: unknown): MoksilgiAreaTemplate[] {
  if (!isRecord(value) || !Array.isArray(value.templates)) {
    return [];
  }

  return value.templates
    .map(normalizeTemplate)
    .filter((template): template is MoksilgiAreaTemplate => template !== null);
}

export async function getMoksilgiAreaTemplates(): Promise<{
  templates: MoksilgiAreaTemplate[];
  error: string | null;
}> {
  const { table, error: clientError } = settingsTable();

  if (!table) {
    return { templates: [], error: clientError };
  }

  const { data, error } = await table
    .select("value")
    .eq("scope_type", "global")
    .is("scope_id", null)
    .eq("key", MOKSILGI_AREA_TEMPLATES_KEY)
    .maybeSingle();

  if (error) {
    console.error("[MOKSILGI_AREA_TEMPLATES_READ_FAILED]", error.message);
    return { templates: [], error: "목실기 영역 양식을 불러오지 못했습니다." };
  }

  return { templates: normalizeTemplates(data?.value), error: null };
}

async function writeTemplates(
  table: SettingsTable,
  templates: MoksilgiAreaTemplate[],
  updatedByProfileId: string,
): Promise<string | null> {
  const { error } = await table.upsert(
    {
      scope_type: "global",
      scope_id: null,
      key: MOKSILGI_AREA_TEMPLATES_KEY,
      value: { templates },
      value_type: "json",
      description: "Moksilgi goal area name templates managed by super admins.",
      updated_by: updatedByProfileId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "scope_type,scope_id,key" },
  );

  if (error) {
    console.error("[MOKSILGI_AREA_TEMPLATES_WRITE_FAILED]", error.message);
    return "목실기 영역 양식을 저장하지 못했습니다.";
  }

  return null;
}

function validateInput(input: MoksilgiAreaTemplateInput):
  | { ok: true; name: string; description: string | null; areas: MoksilgiAreaTemplateArea[] }
  | { ok: false; message: string } {
  const name = input.name.trim();

  if (name.length === 0) {
    return { ok: false, message: "양식 이름을 입력해 주세요." };
  }

  if (name.length > MOKSILGI_AREA_TEMPLATE_NAME_MAX_LENGTH) {
    return {
      ok: false,
      message: `양식 이름은 ${MOKSILGI_AREA_TEMPLATE_NAME_MAX_LENGTH}자 이하여야 합니다.`,
    };
  }

  const description = input.description.trim();

  if (description.length > MOKSILGI_AREA_TEMPLATE_DESCRIPTION_MAX_LENGTH) {
    return {
      ok: false,
      message: `양식 설명은 ${MOKSILGI_AREA_TEMPLATE_DESCRIPTION_MAX_LENGTH}자 이하여야 합니다.`,
    };
  }

  const areas: MoksilgiAreaTemplateArea[] = [];

  for (const [index, area] of input.areas.slice(0, MOKSILGI_AREA_TEMPLATE_MAX_AREAS).entries()) {
    const title = area.title.trim();
    const subtitle = area.subtitle.trim();

    if (title.length === 0) {
      if (subtitle.length > 0) {
        return { ok: false, message: `영역 ${index + 1}의 이름을 입력해 주세요.` };
      }
      continue;
    }

    if (title.length > MOKSILGI_AREA_TEMPLATE_AREA_TITLE_MAX_LENGTH) {
      return {
        ok: false,
        message: `영역 이름은 ${MOKSILGI_AREA_TEMPLATE_AREA_TITLE_MAX_LENGTH}자 이하여야 합니다.`,
      };
    }

    if (subtitle.length > MOKSILGI_AREA_TEMPLATE_AREA_SUBTITLE_MAX_LENGTH) {
      return {
        ok: false,
        message: `영역 설명은 ${MOKSILGI_AREA_TEMPLATE_AREA_SUBTITLE_MAX_LENGTH}자 이하여야 합니다.`,
      };
    }

    areas.push({ title, subtitle: subtitle.length > 0 ? subtitle : null });
  }

  if (areas.length === 0) {
    return { ok: false, message: "영역 이름을 하나 이상 입력해 주세요." };
  }

  return { ok: true, name, description: description.length > 0 ? description : null, areas };
}

export async function saveMoksilgiAreaTemplate(
  input: MoksilgiAreaTemplateInput,
  updatedByProfileId: string,
): Promise<{ error: string | null }> {
  const validated = validateInput(input);

  if (!validated.ok) {
    return { error: validated.message };
  }

  const { table, error: clientError } = settingsTable();

  if (!table) {
    return { error: clientError };
  }

  const current = await getMoksilgiAreaTemplates();

  if (current.error) {
    return { error: current.error };
  }

  const now = new Date().toISOString();
  const nextTemplate: MoksilgiAreaTemplate = {
    id: input.id ?? crypto.randomUUID(),
    name: validated.name,
    description: validated.description,
    areas: validated.areas,
    is_active: input.isActive,
    updated_at: now,
  };

  const exists = input.id !== null && current.templates.some((item) => item.id === input.id);

  if (input.id !== null && !exists) {
    return { error: "수정할 양식을 찾을 수 없습니다." };
  }

  if (!exists && current.templates.length >= MOKSILGI_AREA_TEMPLATE_MAX_COUNT) {
    return { error: `양식은 최대 ${MOKSILGI_AREA_TEMPLATE_MAX_COUNT}개까지 만들 수 있습니다.` };
  }

  const nextTemplates = exists
    ? current.templates.map((item) => (item.id === input.id ? nextTemplate : item))
    : [...current.templates, nextTemplate];

  return { error: await writeTemplates(table, nextTemplates, updatedByProfileId) };
}

export async function deleteMoksilgiAreaTemplate(
  templateId: string,
  updatedByProfileId: string,
): Promise<{ error: string | null }> {
  const { table, error: clientError } = settingsTable();

  if (!table) {
    return { error: clientError };
  }

  const current = await getMoksilgiAreaTemplates();

  if (current.error) {
    return { error: current.error };
  }

  if (!current.templates.some((item) => item.id === templateId)) {
    return { error: "삭제할 양식을 찾을 수 없습니다." };
  }

  return {
    error: await writeTemplates(
      table,
      current.templates.filter((item) => item.id !== templateId),
      updatedByProfileId,
    ),
  };
}
