# Launch readiness

## Staging and production configuration

Use the exact HTTPS app origin as `NEXT_PUBLIC_SITE_URL`. Redirect any
alternate hostname to it before sign-in. Configure TLS and HSTS at the edge
after verifying the HTTPS origin, and allow both `/auth/callback` and `/auth/recovery` on that origin in
Supabase. Open password reset links in the requesting browser. Keep service and provider credentials server-side.

Apply pending Supabase migrations in filename order on existing databases.
`supabase/apply-all.sql` is for a fresh database. The read-only launch probe
for this revision is `launch_readiness_employee_brief()`, installed by
`20261213143000_employee_brief.sql`. A database missing the final
migration must return HTTP 503 with `schema: incomplete`. Verify staging can return
`200` from `/api/health` with `database: reachable`, `serviceRole: reachable`,
`schema: ready`, and `providers: available`. For a release that accepts new
documents, also require `knowledgeIndexing: available`. Free-only chat keeps
indexing disabled. These values report configuration. Index a test document and
get a cited answer to verify the provider end to end.

The employee brief migration preserves existing profiles by defaulting to the
device voice and an empty list of requested fields. Apply it before rolling
out the updated employee queries. Rehearse on a disposable copy first.
Check creation and editing with manager and member accounts. Confirm an older
client can save without erasing the new choices. If rolling back the app,
retain the additive migration and check the earlier readiness probe.

Keep the Node origin private behind a trusted proxy. Set `CHAT_CLIENT_IP_HEADER`
to a header the proxy overwrites. Set a unique random `CHAT_IP_SALT` with at
least 32 characters. With a trusted header in production, a missing or short
salt makes health return HTTP 503 with `invalid_chat_ip_config`. The
supported headers are `x-real-ip`, `cf-connecting-ip`, and `x-forwarded-for`
(rightmost value). Requests with no verified address share that employee's
fallback rate limits. Session starts have a separate budget from chat and
confirmations. Select a proxy header only after confirming its trust boundary.

Production HTML uses a per-request script nonce and must use private,
non-cacheable delivery at the edge. Keep one CSP header so the employee's
framing allowlist is applied correctly. Verify a permitted HTTPS host can load
and use the widget and an unlisted host is blocked. Use the
[OAuth and widget checklist](phase-6-checklist.md) for the complete smoke test.

Allow multipart overhead on the upload path. The file limit is 5 MiB, and
the Next.js server action envelope is 6 MiB. Test the real proxy and host
limits with a 5 MiB PDF and reject a file one byte larger.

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
bundle consistency check, production and full dependency audits, the Next.js build,
and Chromium tests against the built widget script. The browser tests load the
launcher on a separate origin with head and body snippets and a fixture chat
frame. To use an installed Chromium, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to
its executable path. The browser suite starts its own app on loopback port 4173.

GitHub Actions targets Linux and Windows for those checks. Linux also runs
the following command with Docker after the production build.

```sh
npm run check:journey
```

Use a clean build without project credentials, Supabase environment settings
or dotenv files. The pinned Supabase CLI creates a temporary project with the
ordered migrations. Reserve loopback ports 4173, 4191 and 56320–56324 for
this run. The tests use synthetic identities, a local mail inbox, Chromium,
PostgREST and local model responses. They exercise recovery, sign-in, onboarding,
PDF indexing, activation, a cited widget answer, confirmation, saved history,
a blocked frame and sign-out. The runner stops its temporary project on exit.
If the host proxies Docker health probes, set
`JOURNEY_PROXY_HEALTH_WORKAROUND=1` for an isolated diagnostic run. This
relaxes the CLI startup probe. The browser tests still require functioning
Auth, database access and successful application health checks.

## Launch decision

- Confirm both release jobs passed on the exact candidate. Record separate
  evidence for a physical phone, Safari and keyboard and screen reader use.
- Test password recovery and an identity outage during sign-out. A local-only
  sign-out must remove access in this browser and explain remote uncertainty.
- Verify an actual password and Google sign-in, sign-out, tenant isolation,
  indexing, grounded chat, and the public widget on the staging origin.
- Verify each enabled provider with an approved test account and spending
  ceiling. Phone, WhatsApp, Calendar, campaign dialing, and paid billing need
  their own live acceptance before activation.
- Confirm the existing Supabase project's backup and recovery plan with the
  owner. Rehearse restoration and rollback on an isolated copy. The action
  receipt triggers now commit with the handoff or booking. Drain writes and
  verify compatibility with the previous app before routing traffic back.
  Reconcile outstanding actions before retrying a provider operation.
- Assign an incident owner, check alerts for degraded health and stalled jobs,
  and review access, retention and redaction for conversations and backups.
- Record evidence in [the verification log](mvp-verification.md). Require
  explicit approval before deploying or enabling any paid integration.
