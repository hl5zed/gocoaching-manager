import type { AiProvider, CompanionLocale, GenerateCompanionReplyInput } from "./types";

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
const DEFAULT_MODEL = "gpt-4.1-mini";
const MAX_OUTPUT_TOKENS = 500;
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 500;
const MIN_REMAINING_MS_FOR_RETRY = 3_000;
const MAX_CONCURRENT_REQUESTS = 5;
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_OPEN_MS = 60_000;

// 서버 인스턴스마다 따로 유지되는 상태다(서버리스 인스턴스 간에는 공유되지 않음).
let activeRequests = 0;
let consecutiveFailures = 0;
let circuitOpenUntil = 0;

class OpenAiRequestError extends Error {
  // 외부 서비스 쪽 문제(제한 시간·네트워크·429·5xx·응답 형식)인지 여부
  providerFailure: boolean;
  retryable: boolean;

  constructor(
    message: string,
    options: { providerFailure: boolean; retryable: boolean },
  ) {
    super(message);
    this.name = "OpenAiRequestError";
    this.providerFailure = options.providerFailure;
    this.retryable = options.retryable;
  }
}

type OpenAIResponsePayload = {
  error?: {
    message?: string;
  };
  model?: string;
  output?: Array<{
    content?: Array<{
      text?: string;
      type?: string;
    }>;
  }>;
  output_text?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
};

function getSystemPrompt(locale: CompanionLocale) {
  const basePrompt = [
    "You are a Christian spiritual formation companion for a coaching app.",
    "Offer concise reflection guidance, three gentle questions, one small practice, and a short prayer when appropriate.",
    "Do not condemn, shame, manipulate, or speak as if you are giving prophecy.",
    "Do not claim 'God says' or present your response as certain divine revelation.",
    "Encourage the user to seek pastoral, professional, or emergency help when they describe crisis, abuse, self-harm, or danger.",
    "Keep the response practical, humble, and within the user's selected language.",
  ].join(" ");

  if (locale === "ko") {
    return `${basePrompt} Respond in Korean.`;
  }

  if (locale === "th") {
    return `${basePrompt} Respond in Thai.`;
  }

  return `${basePrompt} Respond in English.`;
}

function getModel() {
  return process.env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;
}

function getMaxOutputTokens(input: GenerateCompanionReplyInput) {
  return Math.min(input.maxOutputTokens, MAX_OUTPUT_TOKENS);
}

function extractText(payload: OpenAIResponsePayload) {
  if (typeof payload.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text.trim();
  }

  const text = payload.output
    ?.flatMap((item) => item.content ?? [])
    .map((content) => content.text)
    .filter((value): value is string => typeof value === "string")
    .join("\n")
    .trim();

  if (!text) {
    throw new Error("OpenAI response did not include text output.");
  }

  return text;
}

function getRequestTimeoutMs() {
  const parsed = Number(process.env.AI_REQUEST_TIMEOUT_MS);
  return Number.isInteger(parsed) && parsed > 0
    ? parsed
    : DEFAULT_REQUEST_TIMEOUT_MS;
}

function isAbortError(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function readPayload(response: Response) {
  try {
    return (await response.json()) as OpenAIResponsePayload;
  } catch {
    return null;
  }
}

async function requestOnce(
  apiKey: string,
  input: GenerateCompanionReplyInput,
  model: string,
  signal: AbortSignal,
) {
  let response: Response;

  try {
    response = await fetch(OPENAI_RESPONSES_URL, {
      body: JSON.stringify({
        input: [
          {
            content: [
              {
                text: input.userMessage,
                type: "input_text",
              },
            ],
            role: "user",
            type: "message",
          },
        ],
        instructions: getSystemPrompt(input.locale),
        max_output_tokens: getMaxOutputTokens(input),
        model,
      }),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw new OpenAiRequestError("OpenAI request timed out.", {
        providerFailure: true,
        retryable: false,
      });
    }

    throw new OpenAiRequestError(
      `OpenAI network error: ${error instanceof Error ? error.message : "unknown"}`,
      { providerFailure: true, retryable: true },
    );
  }

  const payload = await readPayload(response);

  if (!response.ok) {
    const transient = response.status === 429 || response.status >= 500;
    throw new OpenAiRequestError(
      payload?.error?.message ?? `OpenAI request failed with ${response.status}.`,
      { providerFailure: transient, retryable: transient },
    );
  }

  if (!payload) {
    throw new OpenAiRequestError("OpenAI response was not valid JSON.", {
      providerFailure: true,
      retryable: false,
    });
  }

  let text: string;

  try {
    text = extractText(payload);
  } catch (error) {
    throw new OpenAiRequestError(
      error instanceof Error ? error.message : "OpenAI response had no text.",
      { providerFailure: true, retryable: false },
    );
  }

  return {
    inputTokens: payload.usage?.input_tokens,
    model: payload.model ?? model,
    outputTokens: payload.usage?.output_tokens,
    text,
  };
}

export const openAiProvider: AiProvider = {
  async generateCompanionReply(input) {
    const apiKey = process.env.OPENAI_API_KEY?.trim();

    if (!apiKey) {
      throw new Error("OPENAI_API_KEY is not configured.");
    }

    if (Date.now() < circuitOpenUntil) {
      throw new Error("OpenAI circuit is open; skipping request.");
    }

    if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
      throw new Error("OpenAI concurrency limit reached.");
    }

    activeRequests += 1;

    try {
      const model = getModel();
      const timeoutMs = getRequestTimeoutMs();
      const deadline = Date.now() + timeoutMs;
      // 재시도를 포함한 전체 대기 시간을 timeoutMs 안으로 제한한다.
      const signal = AbortSignal.timeout(timeoutMs);
      let lastError: unknown = null;

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        try {
          const result = await requestOnce(apiKey, input, model, signal);
          consecutiveFailures = 0;
          return result;
        } catch (error) {
          lastError = error;
          const canRetry =
            error instanceof OpenAiRequestError &&
            error.retryable &&
            attempt < MAX_ATTEMPTS &&
            deadline - Date.now() > MIN_REMAINING_MS_FOR_RETRY;

          if (!canRetry) {
            break;
          }

          await wait(RETRY_DELAY_MS);
        }
      }

      if (lastError instanceof OpenAiRequestError && lastError.providerFailure) {
        consecutiveFailures += 1;

        if (consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
          circuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS;
          consecutiveFailures = 0;
          console.error("[AI_PROVIDER_OPENAI_CIRCUIT_OPEN]", {
            openMs: CIRCUIT_OPEN_MS,
          });
        }
      }

      throw lastError instanceof Error
        ? lastError
        : new Error("OpenAI request failed.");
    } finally {
      activeRequests -= 1;
    }
  },
  name: "openai",
};
