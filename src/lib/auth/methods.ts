/**
 * Sign-in identities reported by Supabase, mapped to display labels. Kept pure
 * so the settings page rendering can be tested without a live session.
 */
export type SignInMethod = {
  provider: string;
  label: string;
  detail: string;
  /** Address Supabase reports for this identity, when the provider shares one. */
  email: string | null;
  emailVerified: boolean;
};

type UserLike = {
  identities?: readonly {
    provider?: string | null;
    identity_data?: { email?: unknown; email_verified?: unknown } | null;
  }[] | null;
  app_metadata?: { providers?: readonly string[] | null } | null;
};

const METHOD_DETAILS: Record<string, { label: string; detail: string }> = {
  email: {
    label: "Email and password",
    detail: "Password sign-in; the address is confirmed through Supabase.",
  },
  google: {
    label: "Google",
    detail: "Google OAuth identity linked through Supabase.",
  },
  phone: {
    label: "Phone",
    detail: "Phone one-time-code sign-in.",
  },
};

const PROVIDER_ORDER = ["email", "google", "phone"];

function rank(provider: string): number {
  const index = PROVIDER_ORDER.indexOf(provider);
  return index === -1 ? PROVIDER_ORDER.length : index;
}

function providerLabel(provider: string): string {
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

export function signInMethods(user: UserLike): SignInMethod[] {
  const identities = new Map<
    string,
    { email: string | null; emailVerified: boolean }
  >();

  for (const identity of user.identities ?? []) {
    const provider =
      typeof identity.provider === "string" ? identity.provider.trim() : "";
    if (provider.length === 0 || identities.has(provider)) continue;

    const rawEmail = identity.identity_data?.email;
    identities.set(provider, {
      email: typeof rawEmail === "string" && rawEmail.length > 0 ? rawEmail : null,
      emailVerified: identity.identity_data?.email_verified === true,
    });
  }

  // Identities are authoritative; the token claim is only a fallback and
  // carries no address of its own.
  if (identities.size === 0) {
    for (const provider of user.app_metadata?.providers ?? []) {
      if (
        typeof provider === "string" &&
        provider.length > 0 &&
        !identities.has(provider)
      ) {
        identities.set(provider, { email: null, emailVerified: false });
      }
    }
  }

  return [...identities.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([provider, { email, emailVerified }]) => ({
      provider,
      ...(METHOD_DETAILS[provider] ?? {
        label: providerLabel(provider),
        detail: "Linked identity.",
      }),
      email,
      emailVerified,
    }));
}

/**
 * True when an identity reports an address other than the account's own. Such
 * an identity is still attached to this user, so both methods open one
 * workspace — the settings page surfaces the difference rather than hiding it.
 */
export function emailDiffers(
  identityEmail: string | null | undefined,
  accountEmail: string | null | undefined,
): boolean {
  if (!identityEmail || !accountEmail) return false;
  return (
    identityEmail.trim().toLowerCase() !== accountEmail.trim().toLowerCase()
  );
}
