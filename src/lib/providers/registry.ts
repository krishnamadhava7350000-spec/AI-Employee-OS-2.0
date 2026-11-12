import { AppError } from "@/lib/errors";
import type { AiProvider, ProviderCapability } from "@/lib/providers/types";

const registry = new Map<string, AiProvider>();

/**
 * Registers an explicitly approved adapter. Phase 1 ships none: enabling a
 * provider requires a reviewed adapter plus explicit approval for its cost and
 * data-processing terms.
 */
export function registerProvider(provider: AiProvider): void {
  if (registry.has(provider.id)) {
    throw new AppError(
      "conflict",
      `Provider "${provider.id}" is already registered`,
    );
  }
  registry.set(provider.id, provider);
}

export function listProviders(): AiProvider[] {
  return [...registry.values()];
}

export type ProviderReadiness = {
  registered: number;
  status: "not_configured" | "available";
  detail: string;
};

export function getProviderReadiness(): ProviderReadiness {
  const registered = registry.size;
  return registered === 0
    ? {
        registered,
        status: "not_configured",
        detail:
          "No provider adapters are enabled. Paid fallbacks are never activated automatically.",
      }
    : {
        registered,
        status: "available",
        detail: "An explicitly registered provider adapter is available.",
      };
}

export function requireProviderFor(
  capability: ProviderCapability,
): AiProvider {
  const provider = listProviders().find((candidate) =>
    candidate.capabilities.includes(capability),
  );
  if (!provider) {
    throw new AppError(
      "provider_unavailable",
      `No approved provider is registered for "${capability}"`,
    );
  }
  return provider;
}

/** Test-only escape hatch; keeps module state from leaking between suites. */
export function resetProviderRegistry(): void {
  registry.clear();
}
