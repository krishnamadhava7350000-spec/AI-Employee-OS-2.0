import { z } from "zod";
import { AppError } from "@/lib/errors";

export const EXPERIENTIAL_ORIGIN = "https://api.experientiallabs.ai";

export function isFreeChatAlias(model: string) {
  return model.endsWith(":free");
}

export function parseKeySpendLimit(value: string | undefined): number | null | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,9})?$/.test(raw)) return null;
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : null;
}

const spendStatus = z.object({ data: z.object({
  limit: z.number().nonnegative().nullable(),
  limit_remaining: z.number().nullable(),
}) });

function blocked(message: string) {
  return new AppError("configuration", "Experiential spend policy blocked dispatch", { publicMessage: message });
}

export async function ensureGatewaySpendAllowed(
  url: URL, apiKey: string, maximumUsd: number | undefined, isFreeChat: boolean,
) {
  if (maximumUsd === undefined) return;
  if (url.origin !== EXPERIENTIAL_ORIGIN) {
    throw blocked("The spend policy requires the official Experiential Labs gateway.");
  }
  if (isFreeChat) return;
  if (maximumUsd === 0) {
    throw blocked("Free-only mode allows :free chat aliases. Knowledge indexing requires an approved gateway spending cap.");
  }

  let response: Response;
  try {
    response = await fetch(`${EXPERIENTIAL_ORIGIN}/api/v1/key`, {
      method: "GET", headers: { authorization: `Bearer ${apiKey}` }, redirect: "error",
      signal: AbortSignal.timeout(5000), cache: "no-store",
    });
  } catch {
    throw blocked("The gateway spending cap could not be verified. Try again later.");
  }
  const key = spendStatus.safeParse(response.ok ? await response.json().catch(() => undefined) : undefined);
  if (!key.success || key.data.data.limit === null || key.data.data.limit_remaining === null ||
    key.data.data.limit_remaining > key.data.data.limit) {
    throw blocked("The gateway has not reported a verifiable spending cap for this key.");
  }
  const { limit, limit_remaining: remaining } = key.data.data;
  if (limit > maximumUsd) {
    throw blocked("The gateway key's cap exceeds the application's approved spending ceiling.");
  }
  if (limit === 0 || remaining <= 0) {
    throw blocked("The gateway key has no remaining budget in its current spending window.");
  }
}
