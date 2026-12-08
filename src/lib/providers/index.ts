import "server-only";

import { AppError } from "@/lib/errors";
import { resolveExperientialChatModel, STORED_EMBEDDING_DIMENSIONS } from "@/lib/env";
import { createExperientialProvider } from "./experiential";
import { createChatFailoverProvider, rankedFreeChatModels } from "./chat-failover";
import { isFreeChatAlias, parseKeySpendLimit } from "./spending";
import type { AiProvider } from "./types";

export type ProviderMode = "experiential" | "disabled";

export type ProviderStatus = {
  mode: ProviderMode;
  label: string;
  model: string;
  embeddingModel: string;
  dimensions: number;
  detail: string;
  spendPolicy: string;
  indexingAllowed: boolean;
};

export type ProviderHealthStatus = "available" | "not_configured";

export function providerHealthStatus(
  mode: ProviderMode,
): ProviderHealthStatus {
  if (mode === "experiential") return "available";
  return "not_configured";
}

export type PublicChatLabel =
  | "Available"
  | "Blocked — no provider"
  | "Disabled";

/** Public chat needs the service-role key and a usable provider together. */
export function publicChatLabel(
  serviceRole: boolean,
  mode: ProviderMode,
): PublicChatLabel {
  if (!serviceRole) return "Disabled";
  return mode === "disabled" ? "Blocked — no provider" : "Available";
}

let cached: AiProvider | undefined;

function readSettings() {
  const apiKey = process.env.EXPLABS_API_KEY?.trim();
  const autoSwitch = process.env.EXPLABS_AUTO_SWITCH === "true";
  const maximumSpendUsd = parseKeySpendLimit(process.env.EXPLABS_MAX_KEY_SPEND_USD);
  const freeModels = rankedFreeChatModels(process.env.EXPLABS_FREE_CHAT_MODELS)
    .filter((model) => maximumSpendUsd !== 0 || isFreeChatAlias(model));
  const model = autoSwitch && freeModels[0] ? freeModels[0] : resolveExperientialChatModel(process.env.EXPLABS_MODEL);
  const dimensions = Number(process.env.EMBEDDING_DIMENSIONS || STORED_EMBEDDING_DIMENSIONS);
  let configurationIssue: string | undefined;
  if (!apiKey) {
    configurationIssue = "Set EXPLABS_API_KEY to enable employee chat and knowledge indexing.";
  } else if (dimensions !== STORED_EMBEDDING_DIMENSIONS) {
    configurationIssue = `Set EMBEDDING_DIMENSIONS to ${STORED_EMBEDDING_DIMENSIONS} to match the stored vectors.`;
  } else if (maximumSpendUsd === null) {
    configurationIssue = "EXPLABS_MAX_KEY_SPEND_USD must be a nonnegative USD amount.";
  } else if (maximumSpendUsd === 0 && (autoSwitch ? freeModels.length === 0 : !isFreeChatAlias(model))) {
    configurationIssue = "Free-only mode needs an approved :free chat alias.";
  } else if (autoSwitch && freeModels.length === 0) {
    configurationIssue = "Auto-switch needs at least one approved model in EXPLABS_FREE_CHAT_MODELS.";
  }

  return {
    apiKey,
    configurationIssue,
    autoSwitch,
    freeModels,
    baseUrl: process.env.EXPLABS_BASE_URL?.trim() || undefined,
    model,
    maximumSpendUsd,
    embeddingModel:
      process.env.EXPLABS_EMBEDDING_MODEL?.trim() || "text-embedding-3-small",
    dimensions,
  };
}

export function getProviderStatus(): ProviderStatus {
  const settings = readSettings();
  const spendPolicy = settings.maximumSpendUsd === undefined ? "Gateway settings only"
    : settings.maximumSpendUsd === null ? "Invalid spending ceiling"
    : settings.maximumSpendUsd === 0 ? "Free-only chat"
    : `Verified gateway key cap up to USD ${settings.maximumSpendUsd} required`;

  if (!settings.configurationIssue) {
    return {
      mode: "experiential",
      label: "Experiential Labs",
      model: settings.model,
      embeddingModel: settings.maximumSpendUsd === 0 ? "Unavailable in free-only mode" : settings.embeddingModel,
      dimensions: settings.dimensions,
      spendPolicy,
      indexingAllowed: settings.maximumSpendUsd !== 0,
      detail: settings.autoSwitch
        ? "Chat switches among approved Experiential models after a model-specific rejection. Free allowance exhaustion can switch only to a :free alias."
        : "Chat and embeddings are routed through the approved Experiential Labs gateway. Automatic switching is off.",
    };
  }

  return {
    mode: "disabled",
    label: "No provider",
    model: "—",
    embeddingModel: "—",
    dimensions: settings.dimensions,
    spendPolicy,
    indexingAllowed: false,
    detail: settings.configurationIssue,
  };
}

export function getAiProvider(): AiProvider {
  if (cached) return cached;

  const settings = readSettings();

  if (!settings.apiKey || settings.configurationIssue) {
    throw new AppError("provider_unavailable", "Experiential Labs is not configured", {
      publicMessage: settings.configurationIssue,
    });
  }

  const config = {
    apiKey: settings.apiKey,
    baseUrl: settings.baseUrl,
    model: settings.model,
    embeddingModel: settings.embeddingModel,
    dimensions: settings.dimensions,
    maximumSpendUsd: settings.maximumSpendUsd ?? undefined,
  };
  cached = settings.autoSwitch
    ? createChatFailoverProvider(config, settings.freeModels)
    : createExperientialProvider(config);
  return cached;
}

/** Tests only: clears the memoized provider. */
export function resetProviderCache(): void {
  cached = undefined;
}
