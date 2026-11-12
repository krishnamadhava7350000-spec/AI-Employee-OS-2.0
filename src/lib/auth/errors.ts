/**
 * Supabase auth failures mapped to stable UI codes. Kept pure so the mapping
 * can be tested without a running Supabase project.
 */
export type AuthFailure = {
  code?: string | null;
  status?: number | null;
};

export type SignUpErrorCode =
  | "already_registered"
  | "weak_password"
  | "email_not_authorized"
  | "rate_limited"
  | "invalid_email"
  | "signup_disabled"
  | "signup_failed";

export type ResendErrorCode =
  | "email_not_authorized"
  | "rate_limited"
  | "nothing_to_resend"
  | "resend_failed";

export function signUpErrorCode(error: AuthFailure): SignUpErrorCode {
  switch (error.code) {
    case "user_already_exists":
    case "email_exists":
      return "already_registered";
    case "weak_password":
      return "weak_password";
    case "email_address_not_authorized":
      return "email_not_authorized";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "rate_limited";
    case "email_address_invalid":
    case "validation_failed":
      return "invalid_email";
    case "signup_disabled":
    case "email_provider_disabled":
      return "signup_disabled";
    default:
      return error.status === 429 ? "rate_limited" : "signup_failed";
  }
}

export type CallbackErrorCode =
  | "link_expired"
  | "email_in_use"
  | "oauth_cancelled"
  | "oauth_failed";

/**
 * Supabase redirects to /auth/callback with error/error_code when it will not
 * complete a verification or identity link. Expired one-time links arrive as
 * access_denied + otp_expired, so the code is checked before the error reason.
 */
export function callbackErrorCode(
  error: string,
  errorCode?: string | null,
): CallbackErrorCode {
  if (errorCode === "otp_expired") return "link_expired";

  switch (errorCode) {
    // The address already has an account Supabase could not link to.
    case "email_exists":
    case "user_already_exists":
    case "identity_already_exists":
      return "email_in_use";
  }

  return error === "access_denied" ? "oauth_cancelled" : "oauth_failed";
}

export function resendErrorCode(error: AuthFailure): ResendErrorCode {
  switch (error.code) {
    case "email_address_not_authorized":
      return "email_not_authorized";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "rate_limited";
    // No unconfirmed account matches the address, or it is already confirmed.
    case "user_not_found":
    case "user_already_exists":
      return "nothing_to_resend";
    default:
      return error.status === 429 ? "rate_limited" : "resend_failed";
  }
}
