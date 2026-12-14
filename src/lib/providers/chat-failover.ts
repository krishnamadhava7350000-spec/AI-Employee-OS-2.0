import { logger } from "@/lib/logging/logger";
import { AppError } from "@/lib/errors";
import { createExperientialProvider, type ExperientialConfig } from "./experiential";
import { isFreeChatAlias } from "./spending";
import type { AiProvider } from "./types";

const rankedModels = [
  "gpt-6-luna:free",
  "deepseek-v4.1-flash:free",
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

/**
 * Codes the gateway returns when one model alias is unusable for this request
 * while other aliases on the same key may still work. Observed live: an alias
 * outside the key's grant is 403 `model_not_granted`, and a model without chat
 * support is 400 `unsupported_capability`.
 */
const modelRejectionCodes = new Set([
  "model_not_found",
  "model_not_granted",
  "model_unavailable",
  "model_quota_exceeded",
  "unsupported_capability",
]);

function rejectionKind(error: unknown): "model" | "account" | "free_limit" | undefined {
  if (!(error instanceof AppError) || error.code !== "provider_unavailable") return;
  const cause = error.cause;
  if (!cause || typeof cause !== "object" || !("status" in cause)) return;
  const code = "gatewayCode" in cause ? cause.gatewayCode : undefined;

  if (code === "free_limit_reached") return "free_limit";
  if (typeof code === "string" && modelRejectionCodes.has(code)) return "model";
  // No model-level signal: treat the key's own permissions and balance as final.
  if (cause.status === 401 || cause.status === 402 || cause.status === 403) return "account";
  if (cause.status === 404) return "model";
  if (cause.status === 429) return "account";
}

export function createChatFailoverProvider(
  config: ExperientialConfig,
  models: string[],
): AiProvider {
  const primary = createExperientialProvider(config);
  const candidates = models.map((model) => createExperientialProvider({ ...config, model }));

  return {
    ...primary,
    async generateChat(input) {
      let lastRejection: unknown;
      let requireFreeAlias = config.maximumSpendUsd === 0;
      for (const [index, candidate] of candidates.entries()) {
        const alias = candidate.model ?? "";
        const started = performance.now();
        const record = (model: string, outcome: string) =>
          logger.info("provider.route", {
            requestId: input.requestId, model, outcome, rank: index + 1,
            provider: "experiential", stage: "chat", freeOnly: requireFreeAlias,
            pricing: isFreeChatAlias(model) ? "free alias" : "metered",
            elapsedMs: Math.round(performance.now() - started),
          });
        if (requireFreeAlias && !isFreeChatAlias(alias)) {
          record(alias, "excluded_by_budget");
          continue;
        }
        try {
          record(alias, "attempt");
          const reply = await candidate.generateChat!(input);
          record(alias, "selected");
          return reply;
        } catch (error) {
          const kind = rejectionKind(error);
          record(alias, kind ?? "stopped");
          if (!kind) throw error;
          lastRejection = error;
          if (kind === "account") break;
          if (kind === "free_limit") requireFreeAlias = true;
        }
      }

      throw lastRejection ?? new AppError("provider_unavailable", "No eligible free chat model is configured");
    },
  };
}
