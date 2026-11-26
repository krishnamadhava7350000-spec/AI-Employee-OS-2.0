export type AppErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "validation"
  | "conflict"
  | "configuration"
  | "provider_unavailable"
  | "internal";

type AppErrorOptions = {
  publicMessage?: string;
  status?: number;
  cause?: unknown;
};

/**
 * Operational error with a message safe to show a user and a message safe to log.
 * Internal/DB/provider details belong in `cause` or log fields, never in `publicMessage`.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;
  readonly publicMessage: string;

  constructor(code: AppErrorCode, message: string, options: AppErrorOptions = {}) {
    super(
      message,
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "AppError";
    this.code = code;
    this.status = options.status ?? STATUS_BY_CODE[code];
    this.publicMessage =
      options.publicMessage ?? PUBLIC_MESSAGE_BY_CODE[code] ?? message;
  }
}

export class ConfigError extends AppError {
  constructor(message: string, options: Omit<AppErrorOptions, "status"> = {}) {
    super("configuration", message, {
      ...options,
      status: 503,
      publicMessage:
        options.publicMessage ??
        "The application is not configured yet. Open the setup page for instructions.",
    });
    this.name = "ConfigError";
  }
}

const STATUS_BY_CODE: Record<AppErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  validation: 422,
  conflict: 409,
  configuration: 503,
  provider_unavailable: 503,
  internal: 500,
};

const PUBLIC_MESSAGE_BY_CODE: Record<AppErrorCode, string> = {
  unauthenticated: "Sign in to continue.",
  forbidden: "You do not have permission to do that.",
  not_found: "That item could not be found.",
  validation: "Please check the information you entered.",
  conflict: "That conflicts with an existing record.",
  configuration: "This service is not configured yet.",
  provider_unavailable:
    "No approved AI provider is configured. Fallback providers are never activated automatically.",
  internal: "Something went wrong. Please try again.",
};

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function toUserMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  return isAppError(error) ? error.publicMessage : fallback;
}

export class ToolOutcomeUnknownError extends Error {
  constructor(message = "Tool outcome could not be verified") {
    super(message);
    this.name = "ToolOutcomeUnknownError";
  }
}
