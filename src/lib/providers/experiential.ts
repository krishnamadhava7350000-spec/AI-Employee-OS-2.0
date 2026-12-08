import { AppError, ConfigError } from "@/lib/errors";
import { STORED_EMBEDDING_DIMENSIONS } from "@/lib/env";
import { ensureGatewaySpendAllowed, EXPERIENTIAL_ORIGIN, isFreeChatAlias } from "./spending";
import type {
  AiProvider,
  ChatCompletionInput,
  ChatCompletionResult,
  ChatMessage,
  EmbeddingInput,
  EmbeddingResult,
} from "./types";

export type ExperientialConfig = {
  apiKey: string;
  baseUrl?: string;
  model: string;
  embeddingModel: string;
  dimensions: number;
  timeoutMs?: number;
  maximumSpendUsd?: number;
};

const DEFAULT_BASE_URL = `${EXPERIENTIAL_ORIGIN}/v1`;
const GATEWAY_CHAT_MODELS = new Set([
  "claude-haiku-5.5",
  "deepseek-v4.1-flash",
  "deepseek-v4.1-flash-1017",
  "deepseek-v4-flash",
  "gpt-6-luna",
  "qwen3.8-27b",
]);

function resolveBaseUrl(config: ExperientialConfig): string {
  return (config.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

async function postJson(
  config: ExperientialConfig,
  path: string,
  body: Record<string, unknown>,
) {
  let response: Response;
  let requestUrl: URL;
  try {
    requestUrl = new URL(`${resolveBaseUrl(config)}${path}`);
    const isFreeChat = path === "/chat/completions" && isFreeChatAlias(config.model);
    if (config.maximumSpendUsd !== undefined) {
      await ensureGatewaySpendAllowed(requestUrl, config.apiKey, config.maximumSpendUsd, isFreeChat);
    }
    response = await fetch(requestUrl.href, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs ?? 45_000),
      cache: "no-store",
      ...(config.maximumSpendUsd !== undefined && { redirect: "error" as const }),
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("provider_unavailable", "AI provider request failed", {
      publicMessage:
        "The AI provider could not be reached. Nothing was executed; please try again.",
      cause: error,
    });
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    let gatewayCode: string | undefined;
    try {
      const code = JSON.parse(detail)?.error?.code;
      if (typeof code === "string" && /^[a-z_]{1,64}$/.test(code)) gatewayCode = code;
    } catch {
      // An unstructured error has no reliable model-level rejection signal.
    }
    throw new AppError(
      "provider_unavailable",
      `AI provider returned HTTP ${response.status}`,
      {
        publicMessage:
          response.status === 429
            ? "The AI provider is rate limiting requests. Please try again shortly."
            : "The AI provider is unavailable right now. Please try again shortly.",
        cause: { status: response.status, gatewayCode, detail: detail.slice(0, 300) },
      },
    );
  }

  try {
    const sameGateway = requestUrl.origin === EXPERIENTIAL_ORIGIN && (!response.url || new URL(response.url).origin === EXPERIENTIAL_ORIGIN);
    const header = sameGateway ? response.headers.get("x-request-id") : null;
    const gatewayRequestId = header && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(header) ? header : undefined;
    return { body: (await response.json()) as unknown, gatewayRequestId };
  } catch (error) {
    throw new AppError("provider_unavailable", "AI provider returned invalid JSON", {
      publicMessage: "The AI provider returned an unreadable response.",
      cause: error,
    });
  }
}

function toWireMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "tool",
      tool_call_id: message.toolCallId ?? "",
      content: message.content,
    };
  }

  if (message.role === "assistant" && message.toolCalls?.length) {
    return {
      role: "assistant",
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: call.arguments },
      })),
    };
  }

  return {
    role: message.role,
    content: message.content,
    ...(message.name ? { name: message.name } : {}),
  };
}

type WireChoice = {
  message?: {
    content?: unknown;
    tool_calls?: unknown;
  };
  finish_reason?: unknown;
};

function parseChatResponse(raw: unknown, providerId: string, model: string): ChatCompletionResult {
  const data = raw as {
    model?: unknown;
    choices?: unknown;
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  };

  const choices = Array.isArray(data?.choices) ? (data.choices as WireChoice[]) : [];
  const choice = choices[0];
  if (!choice) {
    throw new AppError("provider_unavailable", "AI provider returned no choices", {
      publicMessage: "The AI provider returned an empty response.",
    });
  }

  const text =
    typeof choice.message?.content === "string" ? choice.message.content : "";

  const rawCalls = Array.isArray(choice.message?.tool_calls)
    ? (choice.message.tool_calls as unknown[])
    : [];

  const toolCalls = rawCalls.flatMap((entry, index) => {
    const call = entry as {
      id?: unknown;
      function?: { name?: unknown; arguments?: unknown };
    };
    const name = call?.function?.name;
    if (typeof name !== "string" || name.trim() === "") return [];

    return [
      {
        id:
          typeof call.id === "string" && call.id.trim() !== ""
            ? call.id
            : `call_${index}`,
        name: name.trim().slice(0, 80),
        arguments:
          typeof call.function?.arguments === "string"
            ? call.function.arguments
            : "{}",
      },
    ];
  });

  return {
    text: text.trim(),
    toolCalls: toolCalls.slice(0, 4),
    finishReason:
      typeof choice.finish_reason === "string" ? choice.finish_reason : "stop",
    providerId,
    model: typeof data.model === "string" ? data.model : model,
    usage: {
      inputTokens:
        typeof data.usage?.prompt_tokens === "number"
          ? data.usage.prompt_tokens
          : undefined,
      outputTokens:
        typeof data.usage?.completion_tokens === "number"
          ? data.usage.completion_tokens
          : undefined,
    },
  };
}

type WireEmbedding = { index?: unknown; embedding?: unknown };

function parseEmbeddingResponse(
  raw: unknown,
  expected: number,
  providerId: string,
  model: string,
): EmbeddingResult {
  const data = raw as {
    model?: unknown;
    data?: unknown;
    usage?: { prompt_tokens?: unknown };
  };

  const entries = Array.isArray(data?.data) ? (data.data as WireEmbedding[]) : [];
  if (entries.length !== expected) {
    throw new AppError(
      "provider_unavailable",
      `AI provider returned ${entries.length} embeddings for ${expected} inputs`,
      { publicMessage: "The embedding provider returned an incomplete response." },
    );
  }

  const vectors = new Array<number[]>(expected);
  for (const entry of entries) {
    const index = typeof entry?.index === "number" ? entry.index : -1;
    if (!Number.isInteger(index) || index < 0 || index >= expected || vectors[index] !== undefined) {
      throw new AppError("provider_unavailable", "Invalid or duplicate embedding index", {
        publicMessage: "The embedding provider returned an invalid response.",
      });
    }
    if (!Array.isArray(entry.embedding)) {
      throw new AppError(
        "provider_unavailable",
        "Embedding response was not a float array",
        {
          publicMessage:
            "The embedding provider returned an unsupported vector format.",
        },
      );
    }

    const vector = entry.embedding;
    if (
      vector.length !== STORED_EMBEDDING_DIMENSIONS ||
      vector.some((value) => !Number.isFinite(value))
    ) {
      throw new AppError(
        "provider_unavailable",
        "Embedding has an invalid size or contains non-numeric values",
        {
          publicMessage:
            "The configured embedding model does not match this build's vector size.",
        },
      );
    }
    vectors[index] = vector;
  }

  return {
    vectors,
    providerId,
    model: typeof data.model === "string" ? data.model : model,
    usage: {
      inputTokens:
        typeof data.usage?.prompt_tokens === "number"
          ? data.usage.prompt_tokens
          : undefined,
    },
  };
}

export function createExperientialProvider(config: ExperientialConfig): AiProvider {
  if (config.dimensions !== STORED_EMBEDDING_DIMENSIONS) {
    throw new ConfigError(
      `EMBEDDING_DIMENSIONS must be ${STORED_EMBEDDING_DIMENSIONS} in this build`,
      {
        publicMessage:
          "The embedding dimensions setting does not match the stored vector size.",
      },
    );
  }

  return {
    id: "experiential-labs",
    label: "Experiential Labs",
    capabilities: ["text-generation", "embeddings"],
    model: config.model,
    embeddingModel: config.embeddingModel,
    ...(config.maximumSpendUsd !== undefined && {
      verifyEmbeddingSpend: () => ensureGatewaySpendAllowed(new URL(resolveBaseUrl(config)), config.apiKey, config.maximumSpendUsd, false),
    }),

    async generateChat(input: ChatCompletionInput): Promise<ChatCompletionResult> {
      const body: Record<string, unknown> = {
        model: config.model,
        messages: input.messages.map(toWireMessage),
        temperature: input.temperature ?? 0.3,
        max_tokens: input.maxOutputTokens ?? 700,
      };

      if (input.tools?.length) {
        body.tools = input.tools.map((tool) => ({
          type: "function",
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          },
        }));
        body.tool_choice = "auto";
      }

      const chatConfig = GATEWAY_CHAT_MODELS.has(config.model) || isFreeChatAlias(config.model)
        ? { ...config, baseUrl: DEFAULT_BASE_URL }
        : config;
      const reply = await postJson(chatConfig, "/chat/completions", body);
      return { ...parseChatResponse(reply.body, "experiential-labs", config.model), gatewayRequestId: reply.gatewayRequestId };
    },

    async embed(input: EmbeddingInput): Promise<EmbeddingResult> {
      if (input.texts.length === 0) {
        return {
          vectors: [],
          providerId: "experiential-labs",
          model: config.embeddingModel,
        };
      }

      const vectors: number[][] = [];
      for (let offset = 0; offset < input.texts.length; offset += 64) {
        const batch = input.texts.slice(offset, offset + 64);
        const reply = await postJson(config, "/embeddings", {
          model: config.embeddingModel,
          input: batch,
          encoding_format: "float",
        });
        const parsed = parseEmbeddingResponse(
          reply.body,
          batch.length,
          "experiential-labs",
          config.embeddingModel,
        );
        input.onBatchUsage?.({ providerId: parsed.providerId, model: parsed.model, usage: parsed.usage, gatewayRequestId: reply.gatewayRequestId });
        vectors.push(...parsed.vectors);
      }

      return {
        vectors,
        providerId: "experiential-labs",
        model: config.embeddingModel,
      };
    },
  };
}
