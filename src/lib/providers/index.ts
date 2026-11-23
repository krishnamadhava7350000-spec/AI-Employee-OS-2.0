import "server-only";

import { AppError } from "@/lib/errors";
import { resolveExperientialChatModel } from "@/lib/env";
import { createExperientialProvider } from "./experiential";
import { createChatFailoverProvider, rankedFreeChatModels } from "./chat-failover";
import type { AiProvider } from "./types";

export type ProviderMode = "experiential" | "disabled";

export type ProviderStatus = {
  mode: ProviderMode;
  label: string;
  model: string;
  embeddingModel: string;
  dimensions: number;
  detail: string;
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
  const freeModels = rankedFreeChatModels(process.env.EXPLABS_FREE_CHAT_MODELS);
  const configurationIssue = !apiKey
    ? "Set EXPLABS_API_KEY to enable employee chat and knowledge indexing."
    : autoSwitch && freeModels.length === 0
      ? "Auto-switch needs at least one approved model in EXPLABS_FREE_CHAT_MODELS."
      : undefined;

  return {
    apiKey,
    configurationIssue,
    autoSwitch,
    freeModels,
    baseUrl: process.env.EXPLABS_BASE_URL?.trim() || undefined,
    model: autoSwitch && freeModels[0] ? freeModels[0] : resolveExperientialChatModel(process.env.EXPLABS_MODEL),
    embeddingModel:
      process.env.EXPLABS_EMBEDDING_MODEL?.trim() || "text-embedding-3-small",
    dimensions: Number(process.env.EMBEDDING_DIMENSIONS || 1536),
  };
}

export function getProviderStatus(): ProviderStatus {
  const settings = readSettings();

  if (!settings.configurationIssue) {
    return {
      mode: "experiential",
      label: "Experiential Labs",
      model: settings.model,
      embeddingModel: settings.embeddingModel,
      dimensions: settings.dimensions,
      detail: settings.autoSwitch
        ? "Chat switches among the configured free Experiential models after a model-specific rejection."
        : "Chat and embeddings are routed through the approved Experiential Labs gateway. Automatic switching is off.",
    };
  }

  return {
    mode: "disabled",
    label: "No provider",
    model: "—",
    embeddingModel: "—",
    dimensions: settings.dimensions,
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
