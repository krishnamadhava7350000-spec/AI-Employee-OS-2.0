import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildInvitationUrl, sendInvitationEmail } from "@/lib/email/invite";

const input = {
  to: "teammate@example.com",
  organizationName: "Kestrel Clinic",
  inviteUrl: "http://localhost:4123/invite?token=ab12",
};

type AuthSlice = Pick<SupabaseClient, "auth">;

function mockSupabase(inviteUserByEmail: ReturnType<typeof vi.fn>) {
  return {
    auth: { admin: { inviteUserByEmail } },
  } as unknown as AuthSlice;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("A30: team invitation email through Supabase Auth", () => {
  it("builds a link on any local port", () => {
    expect(buildInvitationUrl("http://localhost:4123", "ab12")).toBe(
      "http://localhost:4123/invite?token=ab12",
    );
  });

  it("returns not_configured when the service role key is missing", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const inviteUserByEmail = vi.fn();
    const result = await sendInvitationEmail(input);
    expect(result).toEqual({ sent: false, reason: "not_configured" });
    expect(inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("uses Supabase admin inviteUserByEmail with the invite link as redirect", async () => {
    const inviteUserByEmail = vi.fn().mockResolvedValue({ data: { user: {} }, error: null });
    const result = await sendInvitationEmail(input, { supabase: mockSupabase(inviteUserByEmail) });
    expect(result).toEqual({ sent: true });
    expect(inviteUserByEmail).toHaveBeenCalledWith("teammate@example.com", {
      redirectTo: input.inviteUrl,
      data: { invited_organization: "Kestrel Clinic" },
    });
  });

  it("classifies existing accounts, rate limits, and failures and never throws", async () => {
    const existing = vi.fn().mockResolvedValue({
      data: { user: null },
      error: {
        code: "user_already_exists",
        status: 422,
        message: "A user with this email address has already been registered",
      },
    });
    expect(await sendInvitationEmail(input, { supabase: mockSupabase(existing) })).toEqual({
      sent: false,
      reason: "already_registered",
    });

    const rateLimited = vi.fn().mockResolvedValue({
      data: { user: null },
      error: { code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" },
    });
    expect(await sendInvitationEmail(input, { supabase: mockSupabase(rateLimited) })).toEqual({
      sent: false,
      reason: "rate_limited",
    });

    const failed = vi.fn().mockResolvedValue({
      data: { user: null },
      error: { code: "unexpected_failure", status: 500, message: "boom" },
    });
    expect(await sendInvitationEmail(input, { supabase: mockSupabase(failed) })).toEqual({
      sent: false,
      reason: "failed",
    });

    const threw = vi.fn().mockRejectedValue(new Error("offline"));
    expect(await sendInvitationEmail(input, { supabase: mockSupabase(threw) })).toEqual({
      sent: false,
      reason: "failed",
    });
  });
});
