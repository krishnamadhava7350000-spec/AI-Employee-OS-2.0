import { z } from "zod";
import { ConfigError } from "@/lib/errors";

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export function resolveExperientialChatModel(value?: string): string {
  const model = value?.trim();
  return !model || model.toLowerCase() === "clef" ? "gpt-6-luna" : model;
}

type EnvSource = Record<string, string | undefined>;

/** Read env explicitly so bundlers can inline the public values. */
function processEnvSource(): EnvSource {
  return {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    EXPLABS_API_KEY: process.env.EXPLABS_API_KEY,
    EXPLABS_BASE_URL: process.env.EXPLABS_BASE_URL,
    EXPLABS_MODEL: process.env.EXPLABS_MODEL,
    EXPLABS_EMBEDDING_MODEL: process.env.EXPLABS_EMBEDDING_MODEL,
    EMBEDDING_DIMENSIONS: process.env.EMBEDDING_DIMENSIONS,
    ALLOW_DEMO_PROVIDER: process.env.ALLOW_DEMO_PROVIDER,
    CHAT_IP_SALT: process.env.CHAT_IP_SALT,
    LOG_LEVEL: process.env.LOG_LEVEL,
  };
}

const httpUrl = z
  .string()
  .trim()
  .refine(
    (value) => {
      try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "must be a valid http(s) URL" },
  );

const optionalHttpUrl = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  httpUrl.optional(),
);

const supabaseKey = z
  .string()
  .trim()
  .min(20, "must be a Supabase publishable/anon key");

const optionalSecret = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(10).optional(),
);

const optionalText = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(1).optional(),
);

const booleanFlag = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

const serverEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: httpUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: supabaseKey,
  NEXT_PUBLIC_SITE_URL: optionalHttpUrl,
  SUPABASE_SERVICE_ROLE_KEY: optionalSecret,
  EXPLABS_API_KEY: optionalSecret,
  EXPLABS_BASE_URL: optionalHttpUrl,
  EXPLABS_MODEL: z.string().optional().transform(resolveExperientialChatModel),
  EXPLABS_EMBEDDING_MODEL: z
    .string()
    .trim()
    .min(1)
    .default("text-embedding-3-small"),
  EMBEDDING_DIMENSIONS: z.coerce
    .number()
    .int()
    .min(256)
    .max(2048)
    .default(1536),
  ALLOW_DEMO_PROVIDER: booleanFlag,
  CHAT_IP_SALT: optionalText,
  LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export const REQUIRED_SUPABASE_ENV_KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
] as const;

export function getMissingSupabaseEnvKeys(
  source: EnvSource = processEnvSource(),
): string[] {
  return REQUIRED_SUPABASE_ENV_KEYS.filter((key) => !source[key]?.trim());
}

export type SupabaseEnvStatus = {
  configured: boolean;
  missing: string[];
  invalid: boolean;
};

/**
 * Setup-page friendly status. Never returns values, only whether they are
 * present and parse.
 */
export function getSupabaseEnvStatus(
  source: EnvSource = processEnvSource(),
): SupabaseEnvStatus {
  const missing = getMissingSupabaseEnvKeys(source);
  if (missing.length > 0) return { configured: false, missing, invalid: false };

  const parsed = serverEnvSchema.safeParse(source);
  return {
    configured: parsed.success,
    missing: [],
    invalid: !parsed.success,
  };
}

export function isSupabaseConfigured(
  source: EnvSource = processEnvSource(),
): boolean {
  return getSupabasePublicConfig(source) !== null;
}

/** Non-throwing config access for middleware and setup screens. */
export function getSupabasePublicConfig(
  source: EnvSource = processEnvSource(),
): { url: string; anonKey: string } | null {
  const parsed = serverEnvSchema.safeParse({
    ...source,
    LOG_LEVEL: source.LOG_LEVEL || "info",
  });
  if (!parsed.success) return null;
  return {
    url: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

let cachedServerEnv: ServerEnv | undefined;

export function getServerEnv(source?: EnvSource): ServerEnv {
  if (!source && cachedServerEnv) return cachedServerEnv;

  const envSource = source ?? processEnvSource();
  const parsed = serverEnvSchema.safeParse({
    ...envSource,
    LOG_LEVEL: envSource.LOG_LEVEL || "info",
  });

  if (!parsed.success) {
    const missing = getMissingSupabaseEnvKeys(envSource);
    if (missing.length > 0) {
      throw new ConfigError(
        `Missing required environment variables: ${missing.join(", ")}`,
        { publicMessage: `Missing configuration: ${missing.join(", ")}` },
      );
    }
    throw new ConfigError(
      `Invalid environment configuration: ${parsed.error.issues
        .map((issue) => issue.path.join(".") || "env")
        .join(", ")}`,
    );
  }

  if (!source) cachedServerEnv = parsed.data;
  return parsed.data;
}

export function getSiteUrl(): string | undefined {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return configured ? configured.replace(/\/+$/, "") : undefined;
}

/**
 * Safe capability status for setup and operations screens. Booleans only;
 * never a value from any secret.
 */
export function getPlatformCapabilities(): {
  serviceRole: boolean;
  aiProvider: boolean;
  demoProviderAllowed: boolean;
  configuredEmbeddingDimensions: number;
} {
  const env = serverEnvSchema.safeParse({
    ...processEnvSource(),
    LOG_LEVEL: "info",
  });
  const parsed = env.success ? env.data : undefined;

  return {
    serviceRole: Boolean(parsed?.SUPABASE_SERVICE_ROLE_KEY),
    aiProvider: Boolean(parsed?.EXPLABS_API_KEY),
    demoProviderAllowed:
      (parsed?.ALLOW_DEMO_PROVIDER ?? false) ||
      process.env.NODE_ENV !== "production",
    configuredEmbeddingDimensions: parsed?.EMBEDDING_DIMENSIONS ?? 1536,
  };
}

/** Reset the cache (tests only). */
export function resetEnvCache(): void {
  cachedServerEnv = undefined;
}
