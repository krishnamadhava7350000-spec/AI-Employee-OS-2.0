# AI Employee OS

The implementation includes a multi-tenant workspace, AI employees, knowledge retrieval, chat and optional channel pilots. The phase table describes implementation scope. The [continuation register](docs/continuation/START-HERE.md) tracks separate acceptance tests and open work.

For optional Telugu job brief recording under **Employees → New employee**, see [local setup and test results](docs/local-speech-checks.md) and [signed-in screenshots](docs/continuation/AIOS-Telugu.pdf). The server setting `BRIEF_TELUGU_ASR_PORT` is disabled by default.

You can create a workspace, build a grounded AI employee from your own documents, test it in a
playground, publish it as a public chat page or embedded widget, and review the conversations and
human handoffs it produces.

## Status

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Foundation, auth, tenant isolation, RLS | **Implemented** |
| 2 | AI employee creation, lifecycle, widget settings | **Implemented** |
| 3 | Knowledge ingestion, chunking, embeddings, retrieval | **Implemented** |
| 4 | Central Brain, tools, confirmations, audit trail | **Implemented** |
| 5 | Public web employee and embeddable widget | **Implemented** |
| 6 | Injection screening, output guards, rate limits, origin checks | **Implemented (deterministic gates)** |
| 7 | Browser voice | Private playground dictation, sending, and reply playback verified in Chrome. Continuous voice conversation and live public-widget QA are pending. |
| 8 | Phone channel | Private call rehearsal, inbound carrier events, and two-way audio with a self-hosted speech bridge implemented. Outbound rehearsal asks permission before continuing. Includes opt-in requested callbacks tested with a simulated carrier. Live carrier and Telugu call quality verification remain pending. |
| 9 | WhatsApp channel | Opt-in follow-up templates and linked text replies tested with simulated Meta responses. Live delivery verification is pending. |
| 10 | External business tools and integrations | Calendar availability and confirmed Google Calendar bookings tested with fixtures. Live calendar verification and scheduled reminders are pending. |
| 11 | Leads and campaigns | India lead list, phone consent, campaign approval, and rehearsal. Live bulk dialing requires approved carrier setup and verification. |
| 12 | Analytics and billing | Workspace analytics, token metering, optional gateway spend controls, owner-only cost review, and INR invoice drafts. Live reconciliation, tax invoice issuance, and payments are pending. |
| 13 | Premium experience | Interactive Workloom homepage, 13 modeled workspace destinations, a shortcut console on Overview, role-aware workspace map, chronological conversation replay, employee role templates, and persistent light and dark themes. See the [implementation review](docs/IMPLEMENTATION_STATUS.md). |
| 14 | Production hardening and launch | Production browser policy, rate limits, and schema readiness checks. Live staging verification and launch approval are pending. |

No paid provider is configured by default, and no fallback is activated automatically.

Deployment and live-verification steps for these gates are tracked in the
[launch readiness guide](docs/launch-readiness.md).
See the [MVP verification report](docs/mvp-verification.md) for
the latest cumulative checks and live configuration blockers.

## Local continuation features

- **Calls → Test call studio** gives workspace owners a [guided rehearsal](docs/operations-studio.md) with fictional recipients, voice, credit and channel controls, consent, retries, routing, test recordings and mock connectors. Live billing, campaign calls and carrier KYC remain disabled in the studio.
- Public chat now offers editable dictation and read-aloud where supported. Reviewed facts can link to local media and saved HTML. Manager-approved callbacks check current suppression before dialing and distinguish carrier acceptance from a confirmed ring.

- **Employees → Workflow simulator** lets managers edit a fictional decision graph, test an offline CRM success, outage or timeout, and branch from a test turn. Save a v1 workflow file to keep the graph. The 20 most recent runs stay in the tab until navigation or refresh. Nothing publishes automatically.
- **Employees → New employee → Describe the job** lets workspace managers type a brief or use an example. Choose **Build draft**, review the proposed settings and select **Apply to form**. Edit the name, greeting, persona, languages, voice and requested details before choosing **Create employee**. Saving creates a private draft. Review access, knowledge and widget settings separately.
- The builder matches keywords locally for appointments, reception, sales and support, with a general assistant fallback. Try “Create a calm receptionist named Anika for a clinic. Handle appointments in Telugu and English. Ask for name, phone and preferred date.” Review suggested details manually, especially exclusions. Field choices guide questions and consent in the prompt. They do not add a structured customer record. The usual transcript retention rules still apply. Voice style controls pitch and speed in the private browser Playground.
- Optional dictation uses browser speech recognition and may send audio to the browser vendor. Use fictional data. Check and correct the transcript before building. Telugu dictation still needs evaluation with a consenting speaker and a supported device.
- **Employees → New employee** imports v1 employee settings into an unsaved draft. Managers can export the form from the new or edit screen. Review the free text for sensitive material before sharing. Selected document IDs must exist in the target workspace. Recheck tools, origins and document scope before activation.
- **Employees, Knowledge and Leads** show 50 records per page. **Campaigns** retains up to 50 draft recipients across contact pages and searches. Its schedule test uses a fictional weekday calendar in India Standard Time. It sends no calls and does not configure a worker.
- **Calls** supports status filters and expandable details. Managers can export the displayed page. The CSV omits carrier IDs, phone numbers and transcript bodies.
- **Employees → Edit → Stage profile for testing** opens a private Playground profile. Send a successful test turn, then use **Profile history** to compare, promote or restore. Existing conversations keep their starting profile. Older conversations use the migration baseline. Access and tools follow current settings. A private preview disables tools. Direct saves remain available.
- **Knowledge → Review facts** accepts one fact per line. Managers decide which facts enter retrieval. Only employees with full knowledge access can use approved facts. Pending and approved facts share a limit of 500 items and 30,000 characters per workspace, up to 1,000 characters per item. This path is separate from file ingestion.
- **Leads → Lead intake** generates a one-time key for a server-side client. The server stores the hash. A form or CRM can submit a lead and check its review status using the same employee key. No contact permission is granted. See [intake contracts and operating limits](docs/launch-readiness.md#lead-intake).
- **Conversations → Outcome review** lets a manager record sentiment alongside an evidence-based outcome. For an unverified booking, download a read-only SQL regression case containing action status, verification flag, slot state and expected diagnosis. **Analytics** counts each customer conversation once for the selected period. Only a verified booking with a matching slot and no incomplete actions or handoff qualifies as resolved.
- This revision requires the pending migrations through `20261214033000_callback_progress.sql`. A failed generation falls back to a safe reply. A claimed phone turn left unanswered for 60 seconds can recover on replay or the next turn. Hangup requests distinguish API acceptance from a rejected or uncertain request. Carrier confirmation of termination is a separate event.

## Stack

- **Next.js 15.5** App Router, React 19, TypeScript strict
- **Tailwind CSS 4**, local Geist fonts, Three.js WebGL scenes
- **Supabase** Postgres, Auth, RLS, pgvector
- **Experiential Labs** OpenAI-compatible gateway for chat and embeddings

The locked [blueprint stack rules](docs/blueprint-stack.md) describe the Cloudflare and Supabase split and what exists today.

## Quick start

Prerequisites: Node.js 24 and npm for the release checks.

1. **Install**

   ```bash
   npm ci
   ```

2. **Create a Supabase project** and apply every SQL file in
   [supabase/migrations](supabase/migrations) in filename order.

   The knowledge migration requires the `vector` extension, which Supabase provides.

   For an empty project, [supabase/apply-all.sql](supabase/apply-all.sql) contains
   the same migrations in one transaction. Regenerate the bundle with
   `node scripts/generate-supabase-bundle.mjs` after adding a migration.
   Apply only pending migrations to an existing database.

3. **Allow auth callbacks** in Supabase → Authentication → URL Configuration:

   ```text
   http://localhost:3000/auth/callback
   http://localhost:3000/auth/recovery
   ```

   Allow both paths on the canonical HTTPS origin for staging and production.
   Password recovery requires opening the link in the browser that requested it.

   **Continue with Google** is optional. Create an OAuth client in Google Cloud
   Console, set its authorized redirect URI to
   `https://<project-ref>.supabase.co/auth/v1/callback`, then paste the client ID
   and secret into Supabase → Authentication → Providers → Google. No Google
   credentials belong in this project. Until the provider is enabled, the button
   returns to sign-in with an error message.

   Google and password sign-in for the same address resolve to one Supabase user
   (automatic identity linking), so both open the same workspace: a signed-in
   account that already has a membership goes straight to its workspace and
   onboarding never creates a second one. If Supabase declines to link the
   address, sign-in says so and points at the password route.

   Settings → Account lists every identity with the address Supabase reports for
   it and flags one that differs from the account email. **Link Google to this
   account** attaches a Google identity to a signed-in password account through
   Supabase manual linking, which must be enabled under Authentication →
   Providers (Enable Manual Linking).

4. **Set environment variables**

   ```bash
   cp .env.example .env.local
   ```

   | Variable | Required | Purpose |
   | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Yes | `https://<project-ref>.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Publishable/anon key (public by design) |
   | `SUPABASE_SERVICE_ROLE_KEY` | Public chat / Brain | Server-only key. Never expose or prefix with `NEXT_PUBLIC`. |
   | `NEXT_PUBLIC_SITE_URL` | Production | Canonical origin used for auth redirects, links and origin checks |
   | `EXPLABS_API_KEY` | Chat / knowledge indexing | Server-only gateway key |
   | `EXPLABS_BASE_URL`, `EXPLABS_MODEL`, `EXPLABS_EMBEDDING_MODEL` | No | Provider overrides; defaults match the 1536-dimension schema |
   | `EXPLABS_AUTO_SWITCH`, `EXPLABS_FREE_CHAT_MODELS` | No | Set auto-switch to `true` and provide a comma-separated list of verified-free chat model IDs |
   | `EXPLABS_MAX_KEY_SPEND_USD` | No | `0` for free-only chat, or a positive USD ceiling for the cap on the gateway key |
   | `EMBEDDING_DIMENSIONS` | No | Must be `1536` for the stored vector column |
   | `CHAT_CLIENT_IP_HEADER` | Trusted proxy only | Use a header the proxy overwrites. Unverified clients share a limit per employee. |
   | `CHAT_IP_SALT` | Production with trusted IP header | Unique random secret of at least 32 characters for rate-limit digests |
   | `LOG_LEVEL` | No | `debug`, `info` (default), `warn`, `error` |

5. **Run**

   ```bash
   npm run dev
   ```

   The homepage starts with **Work in. Proof out.** The instrument turns automatically. Choose **Exploded view** to separate its gates, drag to turn it, or select a stage under **How work moves** to inspect the sample job. **Pause motion** freezes the instrument. Reduced-motion preferences start it still.
   A browser without WebGL shows a 12-second rendered loop under **Scene preview**. A still frame and the sample receipt are available with JavaScript disabled.

   After signing in, Overview’s four console keys open Employees, Knowledge, Conversations and Follow-ups. You can also open these destinations from the activity cards. Drag a section’s model or use its rotation buttons. On a phone, **Switch section** opens the labeled workspace menu.

   If configuration is missing, [`/setup`](src/app/setup/page.tsx) explains it. Otherwise sign up,
   create a workspace, then build an employee.

> If email confirmation is enabled, confirm the address before signing in. For local development
> you may disable confirmation under Authentication → Providers → Email.

### If confirmation emails stop arriving

Supabase's built-in email service is meant for testing, and it explains almost every "the first
mail arrived, later ones never do" case:

- It **only delivers to addresses on the project's team** (Organization → Team). Other addresses
  fail with `email_address_not_authorized`, which retrying cannot fix.
- It allows **2 emails per hour** per project. Further requests are rate limited until the hour
  passes.
- Signing up again with an address that **already has an account sends nothing** — Supabase hides
  whether the account exists. Use **Resend confirmation email** on the login page, or
  resend/confirm the user in Supabase → Authentication → Users.

For dependable delivery, configure custom SMTP under Authentication → Emails → SMTP Settings. For
local development, turning off **Confirm email** under Authentication → Providers → Email skips
the mail round trip entirely. Sign-up and resend report these causes directly instead of asking
you to retry.

Team invitation emails use the same Supabase Auth email delivery as signup and recovery. They need
`SUPABASE_SERVICE_ROLE_KEY`. The built-in email limits above apply, and an address that already
has an auth account does not receive a new invite email. In those cases, or when sending fails, the
invitation is still created and the Team page shows a copyable link to share privately.

## What the product does

### Workspace

- Email/password sign-up, sign-in, confirmation callback, password recovery, Google sign-in and sign-out.
  If remote revocation fails, sign-out clears local session cookies and reports the limitation.
- First-workspace onboarding; multiple memberships with an organization switcher.
- Dashboard with employee, knowledge, conversation, handoff and audit summaries.
- Team directory read from a membership-scoped RPC, with owner-only invitations, role changes,
  revocation and last-owner protection. Invitation links open `/invite`; Supabase Auth sends the
  invite email when the address has no auth account yet.
- Organization settings, gated by role and enforced again by policy.

### AI employees

- Create and edit name, role, persona, tone, languages, goals, greeting and escalation message.
- Lifecycle `draft → active → paused/archived`, with only active employees serving customers.
- Archive employees to retain their conversations. Only archived employees without conversations can be permanently removed.
- Saving an employee and its knowledge scope is atomic. Choose all documents, selected documents, or none.
- Tool allowlist from a reviewed registry (currently one internal tool: human handoff).
- Public widget settings: enablement, allowed origins, and a stable public id.
- Internal playground that exercises the same Brain, without customer exposure.

### Knowledge

- Paste text or upload `.txt`, `.md`, `.csv`, `.json` or text-based `.pdf` (5 MB limit).
- Text extraction, normalization, overlapping chunking and per-document duplicate detection.
- Embeddings stored in pgvector; retrieval is hybrid vector + keyword, tenant-scoped and limited to
  the documents the employee may use.
- A new document moves from processing to ready or failed. Resubmit the same content to retry a failed or expired job. A model refresh keeps the previous index readable until its replacement is complete.
- Original uploads are **not** retained; only extracted text and chunks.

### The Brain

- One orchestration path for public web chat and the internal playground.
- System prompt is built from the employee, organization and retrieved chunks; history is bounded.
- Input screening blocks instruction-override, prompt/secret exfiltration and role-hijack attempts
  before any provider call.
- Output guards deterministically replace confident success claims with no verified action behind
  them, and strip leaked prompt text.
- Tool calls are validated against strict schemas and the employee's allowlist.
- Side-effecting tools require **single-use confirmation** with an expiring hashed token.
- Action state machine: `proposed → confirmed → executing → executed | failed | uncertain`.
  Database functions enforce transitions, leases, fencing tokens and terminal-state protection.
- Timeouts are recorded as `uncertain`, never retried automatically.
- Audit events are append-only and contain no message content or credentials.

### Public employee and widget

- Public page at `/e/<publicId>` and an iframe surface at `/embed/<publicId>`.
- Script embed at `/api/widget` renders a launcher and iframe for an allowed origin.
- Sessions use an opaque token; only a SHA-256 hash is stored, with expiry and status. The hosted
  page uses an `httpOnly` cookie; embedded chat also receives the token and sends it as
  `x-chat-session`, because browsers may block cookies in a third-party iframe.
- Public chat and confirmation requests accept up to 16 KiB of JSON. Each distinct chat turn reserves capacity before inference. Provider failures retain that reservation. Confirmations count when claimed.
- The embed surface is restricted by a per-employee CSP `frame-ancestors` allowlist, enforced by
  middleware before the page is served. Unknown, disabled or archived employees are not frameable.
- Public chat can be viewed by organization members but never written directly from the browser.

## Security model

**Trust boundaries**

- Middleware refreshes Supabase cookies but is **not** the authorization boundary. Every page,
  layout and server action re-verifies the user with `auth.getUser()` and resolves membership
  server-side.
- The active-organization cookie is a preference only; it is validated against the user's own
  membership rows on every use.
- The service-role key exists only in server modules. It is used for anonymous customer sessions,
  public chat persistence and Brain execution; those routes derive tenant and employee ids from
  validated records, never from client-supplied fields.

**Database**

- RLS on every tenant table. Members may read their organization's employees, documents,
  conversations, messages, actions and handoffs; only managers may read audit events.
- No client write policy exists for tenant content. Anonymous users have no table privileges.
- Service-role grants are explicit and least-privilege. `brain_actions` has no direct `UPDATE`
  grant: state changes go through `SECURITY DEFINER` RPCs.
- Confirmation and execution RPCs check status, token hash, lease ownership, fencing token and
  expiry. A second confirmation finds no `proposed` row.
- `audit_events` rejects updates and deletes with a trigger.
- Public ids are separate from internal employee ids, so a customer surface cannot confer
  organization authority.

**Application**

- Zod schemas validate every mutation and tool argument.
- Environment values are validated at startup; logs redact sensitive keys recursively and never
  include secret values, raw IPs or message content in audit metadata.
- Auth email redirects reject open-redirect paths (`//`, schemes, backslashes).
- `X-Frame-Options` is deliberately omitted: it cannot express an allowlist. Framing is controlled
  by CSP `frame-ancestors` (`'self'` everywhere, plus the employee's origins on `/embed/<publicId>`).
  Baseline headers add `nosniff`, strict-origin referrer policy and a restricted permissions policy;
  `X-Powered-By` is disabled.
- Provider registry: any capability request without an explicitly registered adapter throws
  `provider_unavailable`. No automatic paid fallback.

## Verification

Follow the [release checklist](docs/launch-readiness.md) from a clean checkout. Review [recorded verification](docs/mvp-verification.md) for test scope and outstanding checks.

```bash
npm ci
npx playwright install --with-deps chromium
npm run check:release
npm run check:journey  # Linux with Docker, after the production build
npm run check:staging  # Isolated HTTPS recovery rehearsal with local Docker and OpenSSL
```

Coverage highlights:

- **RLS / Postgres** (`tests/rls.test.ts`): the real foundation migration is applied to isolated
  compiled Postgres (`@electric-sql/pglite`) with a stubbed `auth` schema, then exercised for
  tenant filtering, cross-tenant updates, denied direct writes, column grants and RPC access.
- **Schema** (`tests/schema.test.ts`): all migrations apply in order and key constraints,
  indexes, triggers and functions exist.
- **Brain lifecycle** (`tests/brain.test.ts`): injection is blocked before the provider is called;
  a handoff is proposed, confirmed, executed exactly once, and a reused token is rejected; an
  unverified success claim is replaced; disallowed tools and invalid arguments create no action.
  Uses an in-memory Supabase-compatible harness, not a live project.
- **Security gates** (`tests/security.test.ts`): input screening, output guards, origin allowlists,
  frame-ancestor policies, cookie parsing and token hashing.
- **Chunking / providers** (`tests/chunk.test.ts`, `tests/providers.test.ts`): overlap and size
  invariants, provider capability gates and provider failure handling.

Route behavior was exercised with and without placeholder Supabase configuration: unconfigured
protected routes redirect to `/setup`. Configured but signed-out routes redirect to `/login`.
`/api/health` checks the browser key, server credential, and launch schema
separately. It returns `503` if a required check fails or chat is unconfigured.
The provider field reports configuration readiness.

**Live runs:** against the configured Supabase project this workspace has exercised a password
sign-in, a completed Google sign-in (same email, landing in the existing workspace rather than
creating another), organization creation through `/onboarding`, employee creation, and a
playground chat through `/api/employees/[id]/chat`.

Before demo mode was removed, knowledge ingestion was exercised end to end against the project: a
document was chunked, embedded, stored as `ready` with one `local-hash-v1` embedding per chunk,
re-submitted to prove checksum deduplication, retrieved for an employee with knowledge access
`all` through the RLS-scoped `match_employee_knowledge` RPC, and then deleted. These runs used the
deterministic demo provider; the configured gateway key is not spent by verification.

The public surfaces were exercised locally: a temporary active employee accepted a session from an
allowlisted third-party origin, answered a chat message on the demo provider, and served
`/e/[publicId]`, `/embed/[publicId]` and `/api/widget`. The embed response carried
`frame-ancestors 'self' http://localhost:4100`, a request from an unlisted origin was rejected with
403, and the session cookie was issued. The test employee, its session, conversation and
rate-limit rows were deleted afterwards.

**Not executed:** the public surfaces against a deployed URL or from a real third-party host page.
Those paths are implemented and covered by unit/SQL tests and the fake-client Brain test, but
remain unverified on a live deployment.

## Limitations

- **Remaining live checks:** the public surfaces have not run against a deployed URL or a real
  third-party host page. [`/setup`](src/app/setup/page.tsx) is the intended path.
- Browser voice is available in the private employee Playground. Live phone, WhatsApp and Google Calendar pilots still need provider verification. Scheduled reminders are pending.
- Live campaign dialing, tax invoice issuance, and payments are pending.
- No file/object storage: uploads are converted to text and discarded.
- Organization deletion is not implemented.
- Public widget is iframe-based; there is no hosted CDN bundle or versioned widget release.
- Employee chat and knowledge indexing require Experiential Labs. Auto-switch requires at least one approved chat model.
- Production origin, reverse proxy, and live provider setup are environment-specific.
  See the [launch readiness guide](docs/launch-readiness.md).

## Project structure

```text
src/
  app/
    (auth)/                 sign-in, sign-up, auth actions
    (workspace)/            dashboard, employees, knowledge, conversations, team, settings
    api/
      employees/[id]/chat/  internal playground endpoint
      public/employees/     session, chat and confirm endpoints
      widget/               embeddable script
      health/               safe operational probe
    auth/callback/          PKCE code exchange
    auth/google/            starts Google OAuth sign-in
    auth/link-google/       links Google to a signed-in account
    e/[publicId]/           public employee page
    embed/[publicId]/       iframe surface
    onboarding/             first organization (RPC)
    setup/                  configuration guide
  components/               chat, employee form, workspace nav, primitives
  lib/
    auth/                   roles, session and tenant context
    brain/                  prompt, orchestration, tools, repository
    data/                   tenant-scoped read/write layer
    knowledge/              extraction, chunking, embeddings, ingestion
    providers/              provider interface, gateway adapter and registry
    public-chat/            anonymous session cookies and verification
    security/               screening, output guards, origin checks, rate limits
    supabase/               request-scoped client, service client, middleware refresh
    validation/             Zod schemas and safe redirects
  middleware.ts             session refresh + route gating
supabase/migrations/        schema, RLS, grants, RPCs (apply in filename order)
tests/                      Postgres/RLS, schema, Brain lifecycle and unit suites
```

## Handover

Handing this project to another machine, developer or AI agent (GitHub, Codex CLI, or an uploaded
bundle with no repository at all) is documented in [`docs/HANDOVER-CONNECT.md`](docs/HANDOVER-CONNECT.md).
The canonical remote is <https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0> (`origin`, branch `main`).
`bash scripts/export-handover.sh` writes a portable source archive plus a single-file text bundle of
the whole codebase into `handover/` (git-ignored). Runtime secrets are never part of it.

## Next steps

1. Apply the migrations and exercise a live sign-in, ingestion and public chat with real
   credentials.
2. Keep signed-in browser voice and live public-widget verification on the QA list. Use the employee Playground for incoming calls, sales introductions, and requested callbacks. Live telephony and WhatsApp verification depend on approved provider setup.
3. Add external tools one at a time, each with a verified effect and an idempotency key.
4. Verify settled usage and provider rates before issuing invoices.

### Not started: second brain processing

The employees read knowledge documents today. They do not build memory from their own
past conversations yet. **Second brain processing is not implemented.** It is planned for a
future phase: after an employee has enough verified transcripts, a later step could turn
those transcripts into reusable memory that the employee can retrieve, with the same
approval and source rules that knowledge uses now. Do not count it as a current feature,
and do not start it until its phase is deliberately started.

### Planned capabilities by phase

Each AI employee has a role, business knowledge, and permissions that carry across its
enabled channels. Conversations gives the team one place to see what the customer asked,
what the employee did, and which follow-up is still owed.

| Phase | Planned capabilities |
| --- | --- |
| 8 · Phone | Receiving calls and placing individual outbound calls. Use separate inbound and outbound openings and record the call outcome and transcript in Conversations. |
| 9 · WhatsApp | Send approved follow-up messages and link replies to the conversation history. |
| 10 · Business integrations | Check calendar availability, create bookings after confirmation, and send scheduled reminders when a messaging channel is enabled. |
| 11 · Leads and campaigns | Prepare contact lists, run approved bulk calling campaigns, and review lead and campaign outcomes. |
| 12 · Analytics and billing | Track usage by employee, call minutes, spend limits, and invoices. Set rates from verified service costs. |
| 13 · Premium experience | Add role templates for reception, sales, and support. Improve employee setup and the Conversations workspace, with clear light and dark themes. |

Evaluate external services when their phase starts. Compare channel coverage, cost, and
data handling before asking for approval to connect accounts or activate paid services.

### Workspace experience

In **Employees → New employee**, choose Receptionist, Sales advisor, Support specialist,
or Custom. The template fills in the role, persona, tone, goals, and greeting. Review and
edit them before saving the employee as a private draft.

**Conversations** can filter by channel, status, and knowledge gaps. WhatsApp activity
shows on the original conversation. Opening a transcript preserves the list filters, and
long transcripts can be read across pages. Activity timestamps use India Standard Time.
Use **Light** or **Dark** in the workspace navigation to save a theme in your browser.

The Follow-ups inbox uses existing confirmed handoff requests. For an existing database,
apply the `20261123140000_follow_up_inbox.sql` migration once. Owners and admins can
assign a teammate and update status. Workspace members can look up the reference and
open the conversation transcript. A knowledge improvement queue can build on these
transcripts after the phone phase.

#### Workspace analytics

Apply `20261127110000_workspace_analytics.sql` to enable **Analytics** for
workspace owners and admins. The 7-, 30-, and 90-day reports use India Standard
Time and count new web and phone conversations by their start date. The employee
breakdown shows Playground conversations separately and counts verified customer
bookings and handoffs by completion date. Reported call duration comes from
completed Exotel call-detail imports. It shows duration coverage and excludes
webhook leg records so the two sources do not double-count a call. Billing rates
and invoices still require independently verified usage and costs.

Apply `20261127120000_provider_usage.sql` to enable token metering. Analytics
groups chat, knowledge lookup, and indexing by employee and model. It stores
only response metadata and token counts. Successful embedding batches are
counted individually, including batches completed before a subsequent failure.
Missing counts stay unknown and the report shows their coverage. Recording starts
after the migration and does not backfill old responses. Rejected requests and
timeouts have no verified usage in this report. The ledger is best-effort, so
compare it with the provider's usage records before making billing decisions.

Apply `20261127130000_provider_reconciliation.sql` to link new metering rows to
the request IDs returned by Experiential Labs. Then run the read-only comparison
with the app's existing Supabase and Experiential environment settings on Node 24:

```bash
node scripts/reconcile-provider-usage.ts WORKSPACE_UUID 10
```

The command compares the latest 1–25 recorded responses for the supplied
workspace against settled gateway records. It reports matches, differences,
missing counters, unavailable records, and rows without a request link. It reads
only token and status metadata. Earlier rows stay unlinked, and this sample
does not cover attempts that never produced an app metering row.
[Experiential Labs settled generation lookup](https://docs.experientiallabs.ai/reference/openrouter-get-generation)

#### Experiential spending policy

Set `EXPLABS_MAX_KEY_SPEND_USD=0` for chat using exact `:free` aliases from your
gateway catalog. With auto-switch, put those aliases in `EXPLABS_FREE_CHAT_MODELS`.
Without auto-switch, set `EXPLABS_MODEL` to an approved `:free` alias. Free-only
mode pauses new indexing. Existing indexed knowledge is available to keyword search.
When a free allowance runs out, auto-switch can try another `:free` alias.

For capped usage, first attach a budget to the inference key in Experiential
Labs **Access → API Keys**. Then set `EXPLABS_MAX_KEY_SPEND_USD` to the maximum
approved USD amount per budget window. Before a request that could draw gateway
credits, the app checks that the key reports a cap within the ceiling and some
remaining budget. The gateway reserves and enforces the actual budget across
concurrent calls. The check covers the shared gateway key's charged platform
credits. The gateway budget needs BYOK accounting enabled to cover charges on
connected provider accounts. Leaving the app setting blank uses the gateway's
existing settings. See **Settings → Runtime capabilities** for the app policy.
[Key cap reference](https://docs.experientiallabs.ai/reference/openrouter-get-current-key) · [Gateway budgets](https://docs.experientiallabs.ai/docs/access-control)

#### Billing review

Apply `20261127140000_provider_cost_review.sql` to enable **Analytics → Billing
review** for workspace owners. After your workspace records provider usage, run
the cost import on Node 24 with the existing Supabase and Experiential credentials
and the workspace ID.

```bash
node scripts/sync-provider-costs.ts WORKSPACE_UUID 7d 5
```

The command reads settled gateway pages in the selected `24h`, `7d`, or `30d`
window. It imports charges only for gateway requests unambiguously linked to
the chosen workspace and skips previously imported records. `more_pages: true`
means the sample ended at its page cap and coverage may be incomplete. The
gateway feed provides up to 30 days of history per run, so run the import
regularly for month-to-month review.

The report groups responses by their app-recorded month in UTC and sums confirmed
gateway credit charges in USD. It shows gaps for unlinked, unsettled, or unpriced
responses and excludes external provider estimates. It covers recorded app
responses and omits unmatched gateway activity. [Settled usage fields](https://docs.experientiallabs.ai/reference/openrouter-list-usage-requests)

Apply `20261127150000_customer_pricing_drafts.sql` to enable **Billing review →
Customer pricing draft**. Workspace owners can save proposed INR prices for
each million chat input, chat output, or embedding tokens and for each minute
of call time. Use a blank for an unset rate or `0.00` to propose free use.
The example calculator uses manually entered quantities, prorates seconds by
the minute, and rounds each line to the nearest paise. It displays a subtotal
before tax. Proposed rates remain inactive.

Apply `20261127160000_invoice_preparation.sql` after customer pricing drafts.
In **Billing review → Invoice preparation**, an owner can approve a saved rate
revision for drafts, then enter quantities cross-checked against a reconciliation
reference for an elapsed service period in India Standard Time. The saved draft
retains its quantities, rates, and exact before-tax amounts after later revisions.
Owners can reopen or download a text copy for review. Tax invoice issuance and
payments still require verified live usage, approved tax and commercial terms,
and an authorized payment setup.

#### India leads and campaign rehearsal

Apply `20261127100000_leads_and_campaigns.sql` to an existing database after its
earlier migrations. Owners and admins can open **Leads**, add Indian mobile
contacts, and record call consent with a source or reference. An opt-out takes
effect for all pending rehearsals in the workspace.

Open **Campaigns** to choose an active employee, up to 50 eligible contacts,
and the outbound opening script. Review the draft, approve it, then run the
rehearsal. The rehearsal records eligibility at run time and skips a contact
whose consent changed after approval or whose lead is closed. It places zero
calls. No automatic national registry check is implemented or verified. Live
bulk dialing awaits an approved carrier contract, an independently verified
screening workflow for the intended traffic, and a live pilot.

#### India phone pilot

The Calls page supports importing an existing call by ID from an Exotel Mumbai
account. Local tests use simulated carrier responses. To enable the import
after the phone history migration, configure server-side `EXOTEL_ACCOUNT_SID`,
`EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, and `EXOTEL_PHONE_NUMBER_SID` (the exact
line identifier in the carrier's call details), plus `EXOTEL_ORGANIZATION_ID`
and `EXOTEL_EMPLOYEE_ID` for that line. Owners and admins of that workspace
can then fetch a call summary. The adapter interprets offset-free timestamps as
India Standard Time and stores the call ID, direction, status, event time and duration.

Before activating real calls, confirm Indian number availability, business KYC,
and inbound pricing with the carrier. Confirm the applicable sender registration,
number series, recipient consent and preference requirements for the intended
outbound traffic. Plan service callbacks and promotional campaigns separately.
See [TRAI sender guidance](https://trai.gov.in/advice-to-senders) and
[Exotel call details](https://developer.exotel.com/docs/voice-v1/api-reference/call-details).

**Incoming call events.** For an ExoPhone provisioned for HTTPS ExoML events,
the inbound-only receiver is `POST /api/phone/exotel/inbound`. Apply the phone
history and `20261125100000_phone_leg_outcomes.sql` migrations before enabling
it. Register the HTTPS URL for inbound events on that line with Exotel support.
Use Basic authentication with username `exotel` and a dedicated random password
of at least 32 characters in `EXOTEL_INBOUND_WEBHOOK_PASSWORD`. Set
`EXOTEL_INBOUND_EXOPHONE` to the exact line value delivered by Exotel, alongside
the existing account, workspace and employee IDs. Register this URL only for
that incoming line. Outbound leg creation uses its own event configuration.

The Calls page shows the latest reported state for each leg. A repeated event
updates the same row. “Ended” means the carrier reported termination without a
recognized outcome. Caller numbers and audio are omitted from these records.
This receiver uses leg IDs. The manual importer uses carrier call IDs. The
receiver has been exercised locally with fixtures. Live delivery, spoken answers,
and outbound dialing still require carrier verification.
[Exotel event endpoint](https://developer.exotel.com/docs/exoml/event-endpoint)

**Inbound phone conversations.** Apply the phone migrations through
`20261128100000_phone_turn_completion.sql`. A trusted speech bridge can send
finalized caller transcripts to `POST /api/phone/turn`.
Set a separate random `PHONE_SPEECH_BRIDGE_KEY` of at least 32 characters and send
it in the HTTPS Authorization header as a Bearer token. The bridge and the
lifecycle webhook must use the same Exotel **leg ID**. An answered inbound leg
and an active employee in the configured workspace are required.

Send `{"legId":"<leg>","turn":0}` for the opening greeting. Then send each final
utterance in order, starting with `{"legId":"<leg>","turn":1,"text":"What is the price?"}`.
Each successful response contains the turn number and text for playback. The
Brain uses the employee’s customer-facing knowledge and the transcript of this
call. The team can read the transcript under **Calls → View transcript** or
**Conversations**. The latest completed turn can be retrieved again with the
same input. A conflicting or in-progress turn returns HTTP 409. After an ambiguous
processing failure, end the exchange if the saved reply cannot be retrieved.
An explicit goodbye records one closing reply with `endCall: true`. The updated
bridge plays it and closes the inbound media stream.
Discard playback when the caller hangs up. Speech recognition, synthesis and
the carrier audio connection are separate from this HTTP endpoint.

**Inbound audio bridge.** The optional Python worker connects Exotel audio to a
self-hosted whisper.cpp server, the employee conversation endpoint, and Piper
speech synthesis. See [phone bridge setup and tests](services/phone/README.md).
The India pilot keeps carrier audio dispatch off by default. Once explicitly
enabled for an approved line, an answered event reserves one stream start. The
Calls page shows whether Exotel accepted the request, rejected it, or left its
outcome uncertain. Carrier acceptance alone does not verify audible playback.

**Requested callbacks.** For an approved India service pilot, apply the pending
phone migrations, including `20261126100000_outbound_callbacks.sql` and
`20261128100000_phone_turn_completion.sql`. With the same Exotel account and speech
bridge configured, set `EXOTEL_OUTBOUND_EXOPHONE` to the approved outbound line
and set `EXOTEL_OUTBOUND_WEBHOOK_ORIGIN` to the HTTPS application origin. Register
authenticated ExoML events for the account using the `exotel` username and
the configured webhook password. Callbacks use `/api/phone/exotel/outbound`.
Then explicitly enable `EXOTEL_ENABLE_OUTBOUND_CALLS`.

Workspace owners and admins can open **Calls → Requested callback**, enter
an Indian mobile number and confirm the customer requested the call.
The attempt reserves one carrier request with a five-minute call limit.
A transport timeout is shown as uncertain. Check the carrier before creating
a new attempt. Call history shows carrier progress when events arrive.
After pickup, Aria introduces itself as an AI assistant and asks whether
now is a good time. Once the caller agrees, later turns continue in the same
conversation. An unclear response gets one clarification before the assistant
closes politely. A refusal or explicit goodbye plays one closing reply and asks
the carrier to hang up. Promotional calls stay in the private rehearsal.

[Exotel create leg](https://developer.exotel.com/docs/legs/api-reference/create-leg) ·
[Exotel HTTPS events](https://developer.exotel.com/docs/exoml/event-endpoint)

#### WhatsApp follow-up pilot

Apply `20261126110000_whatsapp_followups.sql` after the earlier migrations.
Configure one workspace, WhatsApp Business Account, and sender phone number ID.
For Meta’s webhook, register the HTTPS `/api/whatsapp/webhook` URL and
subscribe to `messages`. Keep the app secret, the dedicated verification token
and a stable recipient hash key in server settings. Use distinct random values
of at least 32 characters for the verification token and hash key.

For an approved sending pilot, supply a Meta token with permission to send
from that number, a supported Graph API version, and a Meta-approved utility
template with no variables and its exact language code. Check the template
content and current delivery costs in Meta before enabling
`WHATSAPP_ENABLE_FOLLOWUPS`.

In **Follow-ups**, an owner or admin can send one template per open customer
follow-up after confirming that the customer agreed to receive it. An accepted
send records Meta’s message ID and a note in the original conversation.
Meta acceptance records submission. Delivery and read receipts are outside
this pilot. If the send is uncertain, review it in Meta before contacting the
customer again.

Text replies quoting the template are linked by message ID and sender. An
unquoted reply links when the sender has exactly one matching follow-up.
The webhook ignores ambiguous replies, media, business-scoped user IDs, and
events for other accounts or sender lines. Playground conversations are ineligible for sending.

[Meta message API](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-phone-number/message-api) ·
[Meta message webhooks](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages)

#### Google Calendar booking pilot

Apply `20261126120000_calendar_bookings.sql` after the earlier migrations.
For an approved pilot, share a dedicated booking calendar with the configured
Google service account and grant edit access. Enable the Calendar API for that
account’s Google Cloud project. In server settings, configure the workspace ID,
explicit calendar ID, and service account JSON. The booking display timezone
defaults to `Asia/Kolkata`. The integration activates when
`GOOGLE_CALENDAR_ENABLED` is set and the tools are enabled on an employee.

The availability tool checks an exact future interval. The booking tool waits
for a one-use customer confirmation, reserves that interval against other app
booking attempts, and rechecks Google Calendar before writing. The event stores
the slot and a generic appointment title. It has no guests. A successful
result requires a confirmed Google event with the selected start and end times.

A lost insert response triggers a lookup of the same event ID. If verification
fails, the outcome remains uncertain and the interval stays held to prevent
an automatic duplicate. Inspect the calendar and the matching
`calendar_bookings` row before resolving an uncertain attempt. The hold
coordinates bookings through this app. External calendar editors can still
change availability between the check and insert.

[Google freeBusy API](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) ·
[Google event insertion API](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert)
