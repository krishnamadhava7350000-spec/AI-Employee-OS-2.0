import { AppError } from "@/lib/errors";
import { createExperientialProvider, type ExperientialConfig } from "./experiential";
import { createLocalProvider } from "./local";
import type { AiProvider } from "./types";

const rankedModels = [
  "gpt-6-luna",
  "deepseek-v4.1-flash",
  "claude-haiku-5.5",
  "deepseek-v4.1-flash-1017",
  "qwen3.8-27b",
  "deepseek-v4-flash",
];

export function rankedFreeChatModels(value = ""): string[] {
  const approved = new Set(value.split(",").map((model) => model.trim()));
  return rankedModels.filter((model) => approved.has(model));
}

function rejectionKind(error: unknown): "model" | "account" | undefined {
  if (!(error instanceof AppError) || error.code !== "provider_unavailable") return;
  const cause = error.cause;
  if (!cause || typeof cause !== "object" || !("status" in cause)) return;
  const code = "gatewayCode" in cause ? cause.gatewayCode : undefined;

  if (cause.status === 400 || cause.status === 404 || cause.status === 429) {
    if (code === "model_not_found" || code === "model_unavailable" || code === "model_quota_exceeded") {
      return "model";
    }
  }
  if (cause.status === 402 || cause.status === 429) return "account";
}

export function createChatFailoverProvider(
  config: ExperientialConfig,
  models: string[],
  allowDemo: boolean,
): AiProvider {
  const primary = createExperientialProvider(config);
  const candidates = models.map((model) => createExperientialProvider({ ...config, model }));

  return {
    ...primary,
    async generateChat(input) {
      let lastRejection: unknown;
      for (const candidate of candidates) {
        try {
          return await candidate.generateChat!(input);
        } catch (error) {
          const kind = rejectionKind(error);
          if (!kind) throw error;
          lastRejection = error;
          if (kind === "account") break;
        }
      }

      if (allowDemo) return createLocalProvider().generateChat!(input);
      throw lastRejection ?? new AppError("provider_unavailable", "No eligible free chat model is configured");
    },
  };
}
