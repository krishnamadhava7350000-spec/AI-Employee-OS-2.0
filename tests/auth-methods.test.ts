import { describe, expect, it } from "vitest";
import { emailDiffers, signInMethods } from "@/lib/auth/methods";

describe("sign-in methods", () => {
  it("lists a linked Google and password account as two identities", () => {
    const methods = signInMethods({
      identities: [{ provider: "google" }, { provider: "email" }],
    });

    expect(methods.map((method) => method.label)).toEqual([
      "Email and password",
      "Google",
    ]);
  });

  it("falls back to the token's provider claim when identities are absent", () => {
    expect(
      signInMethods({ app_metadata: { providers: ["email"] } }).map(
        (method) => method.label,
      ),
    ).toEqual(["Email and password"]);
  });

  it("deduplicates providers and labels unfamiliar ones", () => {
    const methods = signInMethods({
      identities: [{ provider: "github" }, { provider: "github" }, {}],
    });

    expect(methods).toEqual([
      {
        provider: "github",
        label: "Github",
        detail: "Linked identity.",
        email: null,
        emailVerified: false,
      },
    ]);
    expect(signInMethods({})).toEqual([]);
  });
});

describe("identity email reporting", () => {
  it("reports the address Supabase gives each identity", () => {
    const methods = signInMethods({
      identities: [
        {
          provider: "email",
          identity_data: { email: "owner@example.com", email_verified: true },
        },
        {
          provider: "google",
          identity_data: { email: "Owner@Work.com", email_verified: true },
        },
      ],
    });

    expect(
      methods.map((method) => [method.provider, method.email, method.emailVerified]),
    ).toEqual([
      ["email", "owner@example.com", true],
      ["google", "Owner@Work.com", true],
    ]);
  });

  it("flags an identity whose address differs from the account email", () => {
    expect(emailDiffers("owner@work.com", "owner@example.com")).toBe(true);
    expect(emailDiffers(" OWNER@example.com ", "owner@example.com")).toBe(
      false,
    );
    expect(emailDiffers(null, "owner@example.com")).toBe(false);
    expect(emailDiffers("owner@example.com", undefined)).toBe(false);
  });
});
