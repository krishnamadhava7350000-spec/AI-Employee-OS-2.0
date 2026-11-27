# Launch readiness

## Staging and production configuration

Use the exact HTTPS app origin as `NEXT_PUBLIC_SITE_URL`. Redirect any
alternate hostname to it before sign-in. Configure TLS and HSTS at the edge
after verifying the HTTPS origin, and allow the app's `/auth/callback` in
Supabase. Keep service and provider credentials server-side.

Apply pending Supabase migrations in filename order on existing databases.
`supabase/apply-all.sql` is for a fresh database. The read-only launch probe
comes from `20261127170000_launch_readiness.sql`. Verify staging can return
`200` from `/api/health` with `database: reachable`, `serviceRole: reachable`,
`schema: ready`, and `providers: available`. The provider status confirms
configuration. Verify actual inference separately with an approved test call.

Keep the Node origin private behind a trusted proxy. Set `CHAT_CLIENT_IP_HEADER`
to a header the proxy overwrites, and set a long random `CHAT_IP_SALT`. The
supported headers are `x-real-ip`, `cf-connecting-ip`, and `x-forwarded-for`
(rightmost value). Requests with no verified address share that employee's
fallback rate limits. Session starts have a separate budget from chat and
confirmations. Select a proxy header only after confirming its trust boundary.

Production HTML uses a per-request script nonce and must use private,
non-cacheable delivery at the edge. Keep one CSP header so the employee's
framing allowlist is applied correctly. Verify a permitted HTTPS host can load
and use the widget and an unlisted host is blocked. Use the
[OAuth and widget checklist](phase-6-checklist.md) for the complete smoke test.

## Launch decision

- Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`,
  `npm audit --omit=dev`, and `node scripts/generate-supabase-bundle.mjs --check`
  on the release commit.
- Verify an actual password and Google sign-in, sign-out, tenant isolation,
  indexing, grounded chat, and the public widget on the staging origin.
- Verify each enabled provider with an approved test account and spending
  ceiling. Phone, WhatsApp, Calendar, campaign dialing, and paid billing need
  their own live acceptance before activation.
- Confirm the existing Supabase project's backup and recovery plan with the
  owner. Keep the previous app revision available for rollback and verify
  recovery in an isolated environment.
- Record evidence in [the verification log](mvp-verification.md). Require
  explicit approval before deploying or enabling any paid integration.
