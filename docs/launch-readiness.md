# Launch readiness

## Staging and production configuration

Use the exact HTTPS app origin as `NEXT_PUBLIC_SITE_URL`. Redirect any
alternate hostname to it before sign-in. Configure TLS and HSTS at the edge
after verifying the HTTPS origin, and allow both `/auth/callback` and `/auth/recovery` on that origin in
Supabase. Open password reset links in the requesting browser. Keep service and provider credentials server-side.

Apply pending Supabase migrations in filename order on existing databases.
`supabase/apply-all.sql` is for a fresh database. The read-only launch probe
for this revision is `launch_readiness_progress()`, installed by
`20261214033000_callback_progress.sql`. A database missing the final
migration must return HTTP 503 with `schema: incomplete`. Verify staging can return
`200` from `/api/health` with `database: reachable`, `serviceRole: reachable`,
`schema: ready`, and `providers: available`. For a release that accepts new
documents, also require `knowledgeIndexing: available`. Free-only chat keeps
indexing disabled. These values report configuration. Index a test document and
get a cited answer to verify the provider end to end.

After outcome reviews, apply the pending operations trials, fact sources, callback suppression and callback progress migrations in order. Verify both read-only reports in `supabase/verify-migrations.sql` and `docs/continuation/check-supabase.sql`. Expect 38 matching entries through callback progress, and 39 once `20261223100000_team_management_and_cleanup.sql` (`pending-migrations-20261223.sql` for A30 team invitations, A38 index cleanup, and A31 PDF fact review) is applied. Confirm old clients still read pre-existing data, and check that HTTP dial acceptance alone cannot create a ringing record on the new client. See the [studio and voice verification guide](operations-studio.md).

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

Separately, run `npm run check:staging` for a disposable HTTPS restore and restart test. See [staging scope and remaining checks](external-verification.md#isolated-staging-and-release-checks). The [offline speech worksheet](voice-review.html) needs consenting native reviewers before its results can support any language claims.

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


## Lead intake

Generate a separate employee key from an owner or admin session over HTTPS. Store the key in a server secret store. Rotate it on suspected disclosure. Use the generated employee path for both methods and send the key only in the Authorization header as a Bearer token. Keep request bodies and headers out of telemetry.

Use `POST /api/intake/{employeeId}` with JSON. The two supported contracts accept an Indian mobile number and an optional course or interest. Replace the masked mobile in these examples with an authorized test number in a disposable environment.

```json
{"source":"form","eventId":"form_01","name":"Example Lead","phone":"+91XXXXXXXXXX","course":"Design"}
```

```json
{"source":"crm","eventId":"crm_01","contact":{"fullName":"Example Lead","mobile":"+91XXXXXXXXXX","interest":"Design"}}
```

A new event creates a manual review task and returns 201. Reuse the original event ID and payload on retries. A retry or another event for the same employee and phone inside five minutes returns 200 and the existing reference. A changed payload for an existing event ID or a suppressed contact returns 409. Check the result using `GET /api/intake/{employeeId}?reference={reference}`. Results are limited to the authenticated employee. Both operations count toward 120 authenticated requests per workspace per rolling minute. A maximum of 1,000 new tasks per employee is allowed per India calendar day. Back off on 429. Retry an ambiguous 503 with the same event ID.

No provider credentials, outbound calls, opt-ins or message sends are created by these endpoints. Apply ingress protection and verify each provider contract, consent evidence, opt-outs, scheduling and spending controls separately before enabling any automated dispatch.

## Schema upgrade checks

The four migrations after the employee brief add profile revisions, reviewed facts, intake and outcome reviews in that order. Apply pending files once, in a transaction during a quiet period. Verify that the employee and conversation counts are unchanged. Existing profiles become version 1 and existing conversations start from that baseline. Earlier settings cannot be reconstructed. Confirm readiness with the service-only probe and test a new conversation before switching application traffic. Use an isolated restore for rollback rehearsal.
