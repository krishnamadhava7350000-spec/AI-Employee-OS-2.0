import "server-only";

import { AppError } from "@/lib/errors";
import { resolveExperientialChatModel } from "@/lib/env";
import { createExperientialProvider } from "./experiential";
import { createChatFailoverProvider, rankedFreeChatModels } from "./chat-failover";
import { createLocalProvider } from "./local";
import type { AiProvider } from "./types";

export type ProviderMode = "experiential" | "demo" | "disabled";

export type ProviderStatus = {
  mode: ProviderMode;
  label: string;
  model: string;
  embeddingModel: string;
  dimensions: number;
  detail: string;
};

export type ProviderHealthStatus = "available" | "demo" | "not_configured";

/**
 * Single source of truth for the health probe's provider field. It mirrors the
 * provider the request path would actually use, so demo mode cannot masquerade
 * as either an approved provider or a missing one.
 */
export function providerHealthStatus(
  mode: ProviderMode,
): ProviderHealthStatus {
  if (mode === "experiential") return "available";
  if (mode === "demo") return "demo";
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
  const allowDemo =
    process.env.NODE_ENV !== "production" ||
    process.env.ALLOW_DEMO_PROVIDER === "true";

  return {
    apiKey: !autoSwitch || freeModels.length > 0 ? apiKey : undefined,
    autoSwitch,
    freeModels,
    allowDemo,
    baseUrl: process.env.EXPLABS_BASE_URL?.trim() || undefined,
    model: autoSwitch && freeModels[0] ? freeModels[0] : resolveExperientialChatModel(process.env.EXPLABS_MODEL),
    embeddingModel:
      process.env.EXPLABS_EMBEDDING_MODEL?.trim() || "text-embedding-3-small",
    dimensions: Number(process.env.EMBEDDING_DIMENSIONS || 1536),
  };
}

export function getProviderStatus(): ProviderStatus {
  const settings = readSettings();

  if (settings.apiKey) {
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

  if (settings.allowDemo) {
    return {
      mode: "demo",
      label: "Local demo provider",
      model: "local-demo",
      embeddingModel: "local-hash-v1",
      dimensions: 1536,
      detail: settings.autoSwitch && settings.freeModels.length === 0
        ? "Automatic switching has no eligible gateway models. The local demo provider is active."
        : "No provider key is configured. Deterministic local responses and hash embeddings are enabled for development only.",
    };
  }

  return {
    mode: "disabled",
    label: "No provider",
    model: "—",
    embeddingModel: "—",
    dimensions: settings.dimensions,
    detail:
      "No approved AI provider is configured. Paid fallbacks are never activated automatically.",
  };
}

export function getAiProvider(): AiProvider {
  if (cached) return cached;

  const settings = readSettings();

  if (settings.apiKey) {
    const config = {
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      model: settings.model,
      embeddingModel: settings.embeddingModel,
      dimensions: settings.dimensions,
    };
    cached = settings.autoSwitch
      ? createChatFailoverProvider(config, settings.freeModels, settings.allowDemo)
      : createExperientialProvider(config);
    return cached;
  }

  if (settings.allowDemo) {
    cached = createLocalProvider();
    return cached;
  }

  throw new AppError("provider_unavailable", "No AI provider is configured", {
    publicMessage:
      "No approved AI provider is configured. Add EXPERIENTIAL_LABS credentials to enable employee conversations.",
  });
}

/** Tests only: clears the memoized provider. */
export function resetProviderCache(): void {
  cached = undefined;
}
