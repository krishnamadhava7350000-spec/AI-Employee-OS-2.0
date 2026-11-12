# Phase 6 — deployment and live-verification checklist

Phase 6 is implemented as deterministic gates (injection screening, output guards, rate
limits, origin checks, frame-ancestors CSP). This checklist is for verifying it on a real
deployment. It does not cover Phase 7 or later.

Last verified locally (12 Nov 2026): an allowlisted third-party page framed the embed and
started a session, an unlisted origin was blocked by CSP, and a production build with no
provider key returned `503 provider_unavailable` instead of demo mode.

## Before deploying

- [ ] Apply `supabase/migrations/*` in filename order (or `apply-all.sql`); confirm `vector(1536)`,
      RLS and the action RPCs exist.
- [ ] Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, server-only
      `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL=https://<exact app origin>`, a long random
      `CHAT_IP_SALT`, and `LOG_LEVEL`.
- [ ] `typecheck`, `lint`, `test` and `build` pass on the commit being deployed.

## Google OAuth

- [ ] Google Cloud OAuth *Web* client with redirect URI `https://<ref>.supabase.co/auth/v1/callback`.
- [ ] Supabase → Auth → Providers → Google enabled; Site URL and redirect allowlist include
      `https://<app>/auth/callback`; **Enable Manual Linking** on for the Settings link action.
- [ ] `/auth/google` returns 307 with PKCE verifier cookies; the callback exchanges the code.
- [ ] New Google account → `/onboarding`. Google using an existing password email → `/dashboard`,
      one workspace only (`auth.landed_in_existing_workspace`, `membershipCount: 1`).
- [ ] Cancelled consent → `/login?error=oauth_cancelled`; expired code → `link_expired`;
      identity conflict → `email_in_use`.
- [ ] Settings → Account lists both identities with the emails Supabase reports, shows no
      "Differs" badge when they match, and hides the link button once Google is linked.
- [ ] Sign out, sign in with the password only, and confirm the same workspace and data.

## Origin-locked widget

- [ ] Employee is `active` with the widget enabled; `allowed_origins` contains the exact host-page
      origin (`https://host.example`, scheme + host + port, max 20).
- [ ] The host page loads `<script src="https://<app>/api/widget" data-employee="<publicId>">`.
- [ ] On the real host page the launcher opens the iframe and the greeting renders.
- [ ] The embed response carries `frame-ancestors 'self' https://host.example`.
- [ ] A session POST from an unlisted origin returns 403; the iframe from that page is blocked by
      CSP (`ERR_BLOCKED_BY_RESPONSE`) and shows no content.
- [ ] A message sent from the third-party iframe is stored and answered.
- [ ] Draft or archived employees return 404 for both the embed and the session.
- [ ] Rate limits return 429: 10 sessions/min/IP, 12 messages/min, 40 messages/session.
- [ ] Known by design: same-origin and `NEXT_PUBLIC_SITE_URL` are always allowed, so the app origin
      cannot be locked out; requests without an `Origin` header are accepted for server-to-server
      use. Browsers always send `Origin` on cross-origin POSTs, so neither is a bypass.
- [ ] HTTPS everywhere and `NEXT_PUBLIC_SITE_URL` equal to the deployed origin.

## Leaving demo mode with a provider key

- [ ] Confirm the provider returns **1,536-dimension** embeddings. The adapter enforces that size
      and never sends `dimensions`; Gemini defaults to 3,072 and Mistral/Cohere to 1,024, which
      fail ingestion.
- [ ] Free-tier option for sandbox checks: Google AI Studio (Gemini), base URL
      `https://generativelanguage.googleapis.com/v1beta/openai/`, `gemini-embedding-001`, a current
      Flash chat model. Free-tier inputs are used to improve Google's products, so never send real
      customer conversations through it.
- [ ] Set `EXPLABS_API_KEY`, `EXPLABS_BASE_URL`, `EXPLABS_MODEL`, `EXPLABS_EMBEDDING_MODEL`,
      `EMBEDDING_DIMENSIONS=1536`, `ALLOW_DEMO_PROVIDER=false`; restart.
- [ ] Settings → Runtime capabilities shows the provider, not `DEMO`.
- [ ] Re-ingest knowledge after switching: chunks are tagged with `embedding_model` and retrieval
      filters by it, so old demo vectors never match new queries.
- [ ] Live proof: ingestion reaches `ready` with the new model; a grounded answer cites the
      document; an injection attempt is blocked; an unverified success claim is rewritten; a
      provider 429 shows the friendly error with no fallback.
- [ ] If the provider cannot return 1,536 dimensions, stop and scope it as a schema + adapter
      change rather than forcing it into Phase 6.

## Go/no-go evidence

- [ ] `/api/health` returns 200 with `database: reachable` (its `providers` field is
      registry-based and reads `not_configured` even with a working provider — ignore it).
- [ ] Production with no key fails closed: public chat returns `503` "No approved AI provider is
      configured", never a demo reply.
- [ ] No untracked files; the deployment commit is recorded; README status matches what was
      actually exercised.
