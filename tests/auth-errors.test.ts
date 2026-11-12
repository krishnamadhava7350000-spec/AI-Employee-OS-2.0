import { describe, expect, it } from "vitest";
import {
  callbackErrorCode,
  resendErrorCode,
  signUpErrorCode,
} from "@/lib/auth/errors";

describe("sign-up error mapping", () => {
  it("recognises an address that already has an account", () => {
    expect(signUpErrorCode({ code: "user_already_exists", status: 422 })).toBe(
      "already_registered",
    );
    expect(signUpErrorCode({ code: "email_exists", status: 422 })).toBe(
      "already_registered",
    );
  });

  it("explains the built-in email service limits instead of asking for a retry", () => {
    expect(
      signUpErrorCode({ code: "email_address_not_authorized", status: 422 }),
    ).toBe("email_not_authorized");
    expect(
      signUpErrorCode({ code: "over_email_send_rate_limit", status: 429 }),
    ).toBe("rate_limited");
  });

  it("falls back to the generic failure for anything unrecognised", () => {
    expect(signUpErrorCode({ code: "unexpected_failure", status: 500 })).toBe(
      "signup_failed",
    );
    expect(signUpErrorCode({ code: null, status: 429 })).toBe("rate_limited");
    expect(signUpErrorCode({})).toBe("signup_failed");
  });
});

describe("auth callback error mapping", () => {
  it("reports an expired one-time link before the access_denied reason", () => {
    expect(callbackErrorCode("access_denied", "otp_expired")).toBe(
      "link_expired",
    );
  });

  it("distinguishes an address that already has an account", () => {
    expect(callbackErrorCode("server_error", "email_exists")).toBe(
      "email_in_use",
    );
    expect(callbackErrorCode("server_error", "identity_already_exists")).toBe(
      "email_in_use",
    );
  });

  it("treats an abandoned consent screen as cancelled, not failed", () => {
    expect(callbackErrorCode("access_denied")).toBe("oauth_cancelled");
    expect(callbackErrorCode("server_error", "unexpected_failure")).toBe(
      "oauth_failed",
    );
  });
});

describe("confirmation resend error mapping", () => {
  it("maps delivery restrictions", () => {
    expect(
      resendErrorCode({ code: "email_address_not_authorized", status: 422 }),
    ).toBe("email_not_authorized");
    expect(
      resendErrorCode({ code: "over_email_send_rate_limit", status: 429 }),
    ).toBe("rate_limited");
  });

  it("treats a missing or confirmed account as nothing to resend", () => {
    expect(resendErrorCode({ code: "user_not_found", status: 404 })).toBe(
      "nothing_to_resend",
    );
    expect(resendErrorCode({ code: "user_already_exists", status: 422 })).toBe(
      "nothing_to_resend",
    );
  });

  it("does not disguise transport errors as success", () => {
    expect(resendErrorCode({ code: "unexpected_failure", status: 500 })).toBe(
      "resend_failed",
    );
  });
});
