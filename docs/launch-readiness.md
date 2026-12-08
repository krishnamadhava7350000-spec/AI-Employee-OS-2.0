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
`schema: ready`, and `providers: available`. For a release that accepts new
documents, also require `knowledgeIndexing: available`. Free-only chat keeps
indexing disabled. These values report configuration. Index a test document and
get a cited answer to verify the provider end to end.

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

## Reviewing the candidate

Check out `dev/project-login-verification` (or the proposed release commit)
and record `git rev-parse HEAD` in the review. From a clean checkout with Node
24, run the following commands.

```sh
npm ci
npx playwright install --with-deps chromium
npm run check:release
```

The release command runs TypeScript, lint, the application tests, the SQL
bundle consistency check, the production dependency audit, the Next.js build,
and Chromium tests against the built widget script. The browser tests load the
launcher on a separate origin with head and body snippets and a fixture chat
frame. To use an installed Chromium, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to
its executable path. The browser suite starts its own app on loopback port 4173.

GitHub Actions uses the same command on pushes and pull requests targeting the
development or main branch. Check the run for the exact candidate commit.

## Launch decision

- Confirm the release checks passed on the release commit.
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
