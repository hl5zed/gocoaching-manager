import { NextResponse } from "next/server";
import { getAiProvider, type CompanionLocale } from "@/lib/ai/providers";
import { getSession } from "@/lib/auth/getSession";
import { getVerifiedProfileId } from "@/lib/auth/verified-identity";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { DEFAULT_TIMEZONE, getTodayDateInTimezone } from "@/lib/timezone";


const noStoreHeaders = {
  "Cache-Control": "no-store",
};

const DEFAULT_MAX_INPUT_CHARS = 1500;
const DEFAULT_MAX_DAILY_MESSAGES = 5;
const DEFAULT_MAX_OUTPUT_TOKENS = 500;
const ALLOWED_LOCALES = ["ko", "en", "th"] as const;

type ProfileRow = {
  id: string;
  timezone: string | null;
};

type MessageRow = {
  content: string;
  created_at: string;
  id: string;
  model: string | null;
  provider: string;
  role: "user" | "assistant" | "system";
  user_local_date: string;
};

type SupabaseQueryError = {
  code?: string;
  details?: string | null;
  hint?: string | null;
  message?: string;
};

type SupabaseMaybeSingleResult<TData> = Promise<{
  data: TData | null;
  error: SupabaseQueryError | null;
}>;

type SupabaseListResult<TData> = Promise<{
  data: TData[] | null;
  error: SupabaseQueryError | null;
}>;

type SupabaseRpcResult<TData> = Promise<{
  data: TData | null;
  error: SupabaseQueryError | null;
}>;

type ProfilesTable = {
  select: (columns: "id, timezone") => {
    eq: (column: "auth_user_id" | "id", value: string) => {
      neq: (column: "status", value: "anonymized") => {
        is: (
          column: "deleted_at",
          value: null,
        ) => {
          maybeSingle: () => SupabaseMaybeSingleResult<ProfileRow>;
        };
      };
    };
  };
};

type AiMessagesTable = {
  select: (
    columns: "id, role, content, provider, model, user_local_date, created_at",
  ) => {
    eq: (column: "profile_id", value: string) => {
      is: (column: "deleted_at", value: null) => {
        order: (
          column: "created_at",
          options: { ascending: false },
        ) => {
          limit: (count: number) => SupabaseListResult<MessageRow>;
        };
      };
    };
  };
};

type SpiritualCompanionSupabaseClient = {
  from(table: "profiles"): ProfilesTable;
  from(table: "ai_companion_messages"): AiMessagesTable;
  rpc: (functionName: "current_profile_id") => SupabaseRpcResult<string>;
};

function jsonResponse(
  body: Record<string, unknown>,
  status: 200 | 201 | 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503,
) {
  return NextResponse.json(body, {
    headers: noStoreHeaders,
    status,
  });
}

async function readJson(request: Request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function parsePositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeLocale(value: unknown): CompanionLocale {
  return typeof value === "string" &&
    ALLOWED_LOCALES.includes(value as CompanionLocale)
    ? (value as CompanionLocale)
    : "ko";
}

function normalizeMessage(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 요청 ID(멱등성 키): 없으면 서버가 만들고(예전 화면 호환), 형식이 틀리면 null.
function normalizeRequestId(value: unknown) {
  if (value === undefined || value === null || value === "") {
    return crypto.randomUUID();
  }

  return typeof value === "string" && UUID_PATTERN.test(value.trim())
    ? value.trim().toLowerCase()
    : null;
}

function getSpiritualCompanionClient(supabase: unknown) {
  return supabase as SpiritualCompanionSupabaseClient;
}

async function getDbCurrentProfileId(
  supabase: SpiritualCompanionSupabaseClient,
) {
  const { data, error } = await supabase.rpc("current_profile_id");

  if (error) {
    console.error("[SPIRITUAL_COMPANION_CURRENT_PROFILE_RPC_FAILED]", {
      code: error.code,
      hint: error.hint,
      message: error.message,
    });
    return {
      dbCurrentProfileId: null,
      error: "현재 로그인 사용자의 DB 프로필을 확인할 수 없습니다.",
      status: 500 as const,
    };
  }

  return {
    dbCurrentProfileId: data,
    error: null,
    status: 200 as const,
  };
}

async function getCurrentProfile() {
  const session = await getSession();

  if (!session.user) {
    return {
      error: "로그인이 필요합니다.",
      profile: null,
      status: 401 as const,
    };
  }

  const supabase = getSpiritualCompanionClient(await createSupabaseServerClient());
  const verifiedProfileId = await getVerifiedProfileId();

  const { data: profile, error } = verifiedProfileId
    ? await supabase
        .from("profiles")
        .select("id, timezone")
        .eq("id", verifiedProfileId)
        .neq("status", "anonymized")
        .is("deleted_at", null)
        .maybeSingle()
    : await supabase
        .from("profiles")
        .select("id, timezone")
        .eq("auth_user_id", session.user.id)
        .neq("status", "anonymized")
        .is("deleted_at", null)
        .maybeSingle();

  if (error) {
    console.error("[SPIRITUAL_COMPANION_PROFILE_QUERY_FAILED]", error.message);
    return {
      error: "프로필을 확인할 수 없습니다.",
      profile: null,
      status: 500 as const,
    };
  }

  if (!profile) {
    return {
      error: "현재 로그인 사용자의 프로필을 찾을 수 없습니다.",
      profile: null,
      status: 404 as const,
    };
  }

  return {
    error: null,
    profile,
    status: 200 as const,
  };
}

async function getVerifiedProfileContext() {
  const currentProfile = await getCurrentProfile();

  if (!currentProfile.profile) {
    return {
      dbCurrentProfileId: null,
      error: currentProfile.error,
      profile: null,
      routeProfileId: null,
      status: currentProfile.status,
      supabase: null,
    };
  }

  const supabase = getSpiritualCompanionClient(await createSupabaseServerClient());
  const routeProfileId = currentProfile.profile.id;
  const dbProfileResult = await getDbCurrentProfileId(supabase);

  if (dbProfileResult.error) {
    return {
      dbCurrentProfileId: null,
      error: dbProfileResult.error,
      profile: currentProfile.profile,
      routeProfileId,
      status: dbProfileResult.status,
      supabase,
    };
  }

  const dbCurrentProfileId = dbProfileResult.dbCurrentProfileId;

  if (!dbCurrentProfileId || dbCurrentProfileId !== routeProfileId) {
    console.error("[SPIRITUAL_COMPANION_PROFILE_ID_MISMATCH]", {
      dbCurrentProfileId,
      routeProfileId,
    });
    return {
      dbCurrentProfileId,
      error: "현재 로그인 사용자의 프로필 권한을 확인할 수 없습니다.",
      profile: currentProfile.profile,
      routeProfileId,
      status: 403 as const,
      supabase,
    };
  }

  return {
    dbCurrentProfileId,
    error: null,
    profile: currentProfile.profile,
    routeProfileId,
    status: 200 as const,
    supabase,
  };
}

export async function GET() {
  const profileContext = await getVerifiedProfileContext();

  if (!profileContext.profile || !profileContext.supabase || !profileContext.dbCurrentProfileId) {
    return jsonResponse(
      {
        message: profileContext.error,
        ok: false,
      },
      profileContext.status,
    );
  }

  const { data, error } = await profileContext.supabase
    .from("ai_companion_messages")
    .select("id, role, content, provider, model, user_local_date, created_at")
    .eq("profile_id", profileContext.dbCurrentProfileId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    console.error("[SPIRITUAL_COMPANION_MESSAGES_QUERY_FAILED]", {
      code: error.code,
      message: error.message,
      routeProfileId: profileContext.routeProfileId,
      dbCurrentProfileId: profileContext.dbCurrentProfileId,
    });
    return jsonResponse(
      {
        message: "저장된 대화를 불러올 수 없습니다.",
        ok: false,
      },
      500,
    );
  }

  return jsonResponse(
    {
      messages: (data ?? []).slice().reverse(),
      ok: true,
    },
    200,
  );
}

export async function POST(request: Request) {
  const input = await readJson(request);
  const rawInput = input && typeof input === "object" ? input : {};
  const message = normalizeMessage((rawInput as { message?: unknown }).message);
  const locale = normalizeLocale((rawInput as { locale?: unknown }).locale);
  const requestId = normalizeRequestId(
    (rawInput as { requestId?: unknown }).requestId,
  );
  const maxInputChars = parsePositiveInteger(
    process.env.AI_MAX_INPUT_CHARS,
    DEFAULT_MAX_INPUT_CHARS,
  );
  const maxDailyMessages = parsePositiveInteger(
    process.env.AI_MAX_DAILY_MESSAGES,
    DEFAULT_MAX_DAILY_MESSAGES,
  );
  const maxOutputTokens = parsePositiveInteger(
    process.env.AI_MAX_OUTPUT_TOKENS,
    DEFAULT_MAX_OUTPUT_TOKENS,
  );

  if (!message) {
    return jsonResponse(
      {
        message: "메시지를 입력해 주세요.",
        ok: false,
      },
      400,
    );
  }

  if (!requestId) {
    return jsonResponse(
      {
        message: "요청 형식이 올바르지 않습니다. 새로고침 후 다시 시도해 주세요.",
        ok: false,
      },
      400,
    );
  }

  if (message.length > maxInputChars) {
    return jsonResponse(
      {
        message: `메시지는 ${maxInputChars}자 이하로 입력해 주세요.`,
        ok: false,
      },
      400,
    );
  }

  const profileContext = await getVerifiedProfileContext();

  if (!profileContext.profile || !profileContext.supabase || !profileContext.dbCurrentProfileId) {
    return jsonResponse(
      {
        message: profileContext.error,
        ok: false,
      },
      profileContext.status,
    );
  }

  const userLocalDate = getTodayDateInTimezone(
    profileContext.profile.timezone ?? DEFAULT_TIMEZONE,
  );

  const { client: serviceClient } = createSupabaseServiceClient();

  if (!serviceClient) {
    console.error("[SPIRITUAL_COMPANION_SERVICE_CLIENT_MISSING]");
    return jsonResponse(
      {
        message: "오늘의 대화 가능 횟수를 확인할 수 없습니다.",
        ok: false,
      },
      500,
    );
  }

  const profileId = profileContext.dbCurrentProfileId;

  // 1) 일일 횟수 선점 (0073): 회원·날짜 단위 잠금 후 한도 확인, 같은 요청 ID 재전송 판별
  const { data: reserveRows, error: reserveError } = await serviceClient.rpc(
    "reserve_ai_companion_request",
    {
      p_max_daily: maxDailyMessages,
      p_profile_id: profileId,
      p_request_id: requestId,
      p_user_local_date: userLocalDate,
    },
  );
  const reservation = reserveRows?.[0];

  if (reserveError || !reservation) {
    console.error("[SPIRITUAL_COMPANION_RESERVE_FAILED]", {
      code: reserveError?.code,
      message: reserveError?.message,
      routeProfileId: profileContext.routeProfileId,
    });
    return jsonResponse(
      {
        message: "오늘의 대화 가능 횟수를 확인할 수 없습니다.",
        ok: false,
      },
      500,
    );
  }

  if (reservation.outcome === "limit_reached") {
    return jsonResponse(
      {
        message: "오늘의 AI 동반자 응답 횟수를 모두 사용했습니다.",
        ok: false,
        remainingToday: 0,
      },
      429,
    );
  }

  if (reservation.outcome === "in_progress") {
    return jsonResponse(
      {
        message: "이미 처리 중인 요청입니다. 잠시 후 저장된 대화를 확인해 주세요.",
        ok: false,
        remainingToday: reservation.remaining_today,
      },
      409,
    );
  }

  if (reservation.outcome === "completed") {
    // 이미 처리된 같은 요청: AI를 다시 부르지 않고 저장된 응답을 돌려준다.
    if (!reservation.answer) {
      return jsonResponse(
        {
          message: "이미 처리된 요청입니다.",
          ok: false,
          remainingToday: reservation.remaining_today,
        },
        409,
      );
    }

    return jsonResponse(
      {
        answer: reservation.answer,
        model: reservation.answer_model ?? undefined,
        ok: true,
        provider: reservation.answer_provider ?? "mock",
        remainingToday: reservation.remaining_today,
      },
      201,
    );
  }

  const attemptId = reservation.attempt_id;

  if (!attemptId) {
    console.error("[SPIRITUAL_COMPANION_RESERVE_NO_ATTEMPT]");
    return jsonResponse(
      {
        message: "오늘의 대화 가능 횟수를 확인할 수 없습니다.",
        ok: false,
      },
      500,
    );
  }

  const releaseReservation = async () => {
    const { error } = await serviceClient.rpc("release_ai_companion_request", {
      p_attempt_id: attemptId,
      p_profile_id: profileId,
      p_request_id: requestId,
    });

    if (error) {
      // 해제에 실패해도 2분 뒤에는 선점이 만료되어 횟수에서 빠진다.
      console.error("[SPIRITUAL_COMPANION_RELEASE_FAILED]", {
        code: error.code,
        message: error.message,
      });
    }
  };

  const provider = getAiProvider();

  // 2) 외부 AI 호출. 실패하면 선점을 돌려주고 아무것도 저장하지 않는다.
  let reply: Awaited<ReturnType<typeof provider.generateCompanionReply>>;

  try {
    reply = await provider.generateCompanionReply({
      locale,
      maxOutputTokens,
      userMessage: message,
    });
  } catch (error) {
    console.error("[SPIRITUAL_COMPANION_PROVIDER_FAILED]", {
      message: error instanceof Error ? error.message : "unknown",
      provider: provider.name,
      routeProfileId: profileContext.routeProfileId,
    });
    await releaseReservation();
    return jsonResponse(
      {
        message:
          "AI 동반자가 잠시 응답하지 않습니다. 잠시 후 다시 시도해 주세요.",
        ok: false,
        remainingToday: reservation.remaining_today + 1,
      },
      503,
    );
  }

  // 3) 질문·응답 저장과 완료 표시를 DB 함수 한 트랜잭션으로 처리한다.
  const { error: completeError } = await serviceClient.rpc(
    "complete_ai_companion_request",
    {
      p_assistant_message: reply.text,
      p_attempt_id: attemptId,
      p_input_tokens: reply.inputTokens ?? null,
      p_model: reply.model ?? null,
      p_output_tokens: reply.outputTokens ?? null,
      p_profile_id: profileId,
      p_provider: provider.name,
      p_request_id: requestId,
      p_user_message: message,
    },
  );

  if (completeError) {
    if ((completeError.message ?? "").includes("AI_COMPANION_REQUEST_NOT_PENDING")) {
      return jsonResponse(
        {
          message:
            "요청 처리 시간이 지나 응답을 저장하지 못했습니다. 저장된 대화를 확인한 뒤 다시 시도해 주세요.",
          ok: false,
        },
        409,
      );
    }

    console.error("[SPIRITUAL_COMPANION_COMPLETE_FAILED]", {
      code: completeError.code,
      message: completeError.message,
      routeProfileId: profileContext.routeProfileId,
    });
    await releaseReservation();
    return jsonResponse(
      {
        message: "대화를 저장할 수 없습니다.",
        ok: false,
      },
      500,
    );
  }

  return jsonResponse(
    {
      answer: reply.text,
      model: reply.model,
      ok: true,
      provider: provider.name,
      remainingToday: reservation.remaining_today,
    },
    201,
  );
}
