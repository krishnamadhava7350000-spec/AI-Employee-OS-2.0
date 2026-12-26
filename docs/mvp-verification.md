# MVP verification through Phase 14

## Local audit improvements (A30, A38, A09, A31) · 23 December 2026

Working tree on `dev/project-login-verification` (`437f399` base) adds migration #39 (`supabase/migrations/20261223100000_team_management_and_cleanup.sql`, staged for optional remote apply in `pending-migrations-20261223.sql`), team invitation & role management controls (`src/app/(workspace)/team/`), 20-case deterministic profile promotion policy gate (`src/lib/employee-policy-gate.ts`), PDF fact candidate extraction & `'pdf'` provenance (`src/app/api/knowledge/facts/extract-pdf/route.ts`), and refreshed `scripts/export-handover.sh` orientation text.

- Passed `node scripts/check-roadmap.mjs` (61/72 = 84.72%; 11 external speech/carrier/legal items remain open), `node scripts/generate-supabase-bundle.mjs --check` (39 ordered migrations), `tsc --noEmit`, `eslint .`, **61 test files / 424 tests** (including PGlite tests in `tests/team-and-cleanup.test.ts` and unit tests in `tests/policy-gate-and-facts.test.ts`), `node scripts/check-policy-gate.mjs`, and `next build`.
- Follow-up local changes add invite email delivery through Supabase Auth's existing email path, a `/invite` acceptance page, and policy-gate enforcement on direct edits and employee activation. Focused checks passed: `tsc --noEmit`, `eslint .`, and tests in `tests/invitation-email.test.ts`, `tests/policy-gate-and-facts.test.ts`, and `tests/employee-policy-actions.test.ts`. Invitation email delivery was tested with a mocked admin client and a local browser flow against a fake Supabase HTTP service; live inbox delivery through the hosted Supabase email service is not verified. The full suite, build, and hosted browser journey were not rerun for this follow-up.
- On 26 December 2026, with owner approval, migration #39 was applied once to the hosted Supabase project through the SQL Editor. After apply, the service-role probe `launch_readiness_team_review()` returned `true`, and the signed-in `/team` page showed the member directory and invite form with no pending-migration notice. Live inbox delivery, Playwright browser journeys and live carrier/speech hardware checks remain separate.

## Local speech and editable Telugu briefs · 14 December 2026

`342b095` on `dev/project-login-verification` adds an opt-in manager recorder. Compare `git diff --name-only 4950257 342b095`. [GitHub checks](https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0/actions/runs/49306002310) cover the default configuration. See the [local test procedure and limitations](local-speech-checks.md) and [screenshots](continuation/AIOS-Telugu.pdf).

- Linux release checks passed type checks, lint, 407 tests in 58 files, policy control, SQL bundle validation, both dependency audits, Next.js production build and three Chromium tests. Both audits reported zero known vulnerabilities.
- The disposable Supabase run passed 15 browser journeys with the local recognizer enabled. Another 15 passed with the recognizer disabled, including the disabled route check. An actual MediaRecorder and a virtual microphone captured a synthetic Telugu request. The test checked local discard, separate submission, recognition, transcript correction and applied date versus time fields.
- All 18 phone tests passed with English and Telugu engines enabled. In 20 timed local turns, both languages produced 10 replies each. The local test assistant had a fixed response. No microphone, real carrier or physical speaker was available.
- Fourteen separate synthetic prompts produced a pooled 87.25% word error rate. This run demonstrated significant failures outside the fixed test phrases. **61 of 72 requirements remain credited.** OP-002 needs speaker confirmation, OP-011 needs calibrated physical measurement and OP-009, OP-010, EX-09 and EX-24 need native evaluation. OP-014, OP-016, OP-020, OP-042 and OP-043 still require independent evidence. No hosted database change, real outreach, paid service or deployment was used.

## Isolated recovery and recording controls · 14 December 2026

The [register](continuation/requirements.json) records **61/72 (84.72%)**, up one from 60/72 at `61caa58`. OP-048 passed the original test on project-controlled temporary HTTPS staging. Of the 11 still open, five are partial, one is implemented but unverified and five depend on external evidence. This includes earlier scoped tests and simulations. **Release remains on hold.** See [outstanding evidence and release checks](external-verification.md).

- Application and staging revision `9ed3802`, phone measurements `7cada52` and offline worksheet `a62ddae` share the same Next.js source and migrations. Linux `npm run check:release` on `a62ddae` passed type checking, lint, 403 tests in 57 files, the policy negative control, SQL comparison, both dependency audits, the production build and three Chromium tests. Both audits reported zero known vulnerabilities. [GitHub Actions for a62ddae](https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0/actions/runs/49258572575) provides separate CI results.
- All 14 Chromium journeys passed on the app build with disposable Supabase and synthetic inputs. Recording rehearsal now requires separate notice delivery and a decision by the same owner in the same workspace within ten trial minutes. Tests exercised refusal and withdrawal. Withdrawal removes stored test audio. It cannot revoke an existing downloaded file. OP-042 still requires legal review and independent evidence.
- `npm run check:staging` ran on the cloud computer with a private Docker bridge. Docker bindings for PostgreSQL, API and test mail were checked for loopback only. An ephemeral certificate negotiated TLS 1.3. An untrusted chain and a TLS 1.1 attempt failed. The test checked HSTS, a 308 HTTPS redirect and replacement of client routing headers. Four batches of five health requests passed. This is a short availability check. Both disposable suites used the Docker proxy health workaround.
- A Chromium owner signed in and saved a simulated write with an uncertain result. Stopping the app produced 502. Stopping the database produced 503. Restarting PostgreSQL, PostgREST and Auth restored 200. A test observer posted these outcomes to a local receiver. The authenticated reload preserved the original revision and state digest. Repeating the uncertain write was refused. A dump restored into a second database on the same temporary cluster matched identity, state and access checks. A transaction rolled back there. The temporary stack was removed. Public ingress, sustained load, off-host recovery, external alert delivery and deployment rollback still need checks.
- The Python phone suite passed 13 tests and skipped two that need local English and Telugu engines. Stereo fixtures exercised missing and overlapping turns. A separate offline Chromium exercise exported 14 synthetic rows and `benchmark.py --reviews` read all 14. The managed browser blocked direct file navigation, so tests loaded the worksheet HTML into the page. No reviewer, language quality or actual speaker latency was inferred.
- The hosted Supabase recheck was read-only. All 38 migration markers were present and all 93 application function definitions matched. No new migration was needed. No hosted data was written, outreach activated or site deployed.

## Earlier Operations studio and speech checks · 14 December 2026

Application revision `11ef424` and the test-only follow-up `9266b11` are on `dev/project-login-verification`. Compare `git diff --name-only ef41cd0 9266b11`. The [continuation tracker](continuation/START-HERE.md) retains 72 acceptance tests. **60 have scoped evidence, 12 remain open.** This score includes explicitly simulated workflows and prior evidence. It is not a release percentage.

- Local Linux `npm run check:release` passed type checking, lint, 401 application tests, the policy negative control, SQL bundle comparison, both advisory audits, Next.js production build and two Chromium launcher tests. Neither audit reported a known vulnerability. After adding the cross-channel integration test, type checking, lint and all **402 tests in 57 files** passed on `9266b11`. The application and migrations were unchanged between these commits.
- `npm run check:journey` passed **14 Chromium journeys** on disposable local Supabase with the documented Docker proxy probe workaround. The owner rehearsed plan activation, stale forms, synthetic announcement playback and per-alias receipts. A locally generated spoken WAV played in Chromium. The media preview stopped on quota removal. Typed text, simulated dictation and simulated read-aloud remained usable. Browser speech callbacks do not measure device quality. Separate tests covered ownership, public microphone denial, cross-workspace token refusal and reviewed source files.
- Two-workspace analytics checks seeded synthetic contact markers and verified their absence from activity, provider usage and outcome responses. The web-to-WhatsApp test exercised the manager action, a signed reply and a duplicate event on one migrated database. The Meta response was mocked. No external message was sent.
- `python -m unittest discover -s services/phone -v` passed 11 tests and skipped the two real speech-engine cases. A test WebSocket recovered through loopback conversion backups. On 120 virtual packet trials the interruption detector missed zero starts or ends. Interruption p50/p95 in milliseconds was 160/160 for clean and noisy tones and 224/274 with jitter and loss. Degraded segmentation p50/p95 was 644/677 ms. Audible response timing remains unknown.
- The approved hosted schema upgrade began with 34 matched migrations. After disposable rehearsals, only migrations 35–37 and then 38 were applied in guarded transactions. Both read-only reports matched all **38** files. Comparing the hosted database to the local schema matched 93 application function definitions and 880 structural checks. The service-role readiness function returned true. No customer records were edited. These checks cover schema objects, not Supabase CLI migration-history entries, deployed website health or a staging restore.
- [GitHub Actions for the previous revision](https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0/actions/runs/49203474038) passed Windows, Ubuntu and phone checks on `fb0d59a`. See [the current application run](https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0/actions/runs/49241252898) for independent job results on `9266b11`.

**Release remains on hold.** See [how to use the studio](operations-studio.md) and [the remaining evidence checklist](external-verification.md). This work did not deploy the website, activate a paid service, enable automated campaigns or certify any real carrier, payment, language or device.

## Release policy gate · 0366c22 · 14 December 2026

[GitHub Actions run 49198157287](https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0/actions/runs/49198157287) passed both release jobs and the phone job. Linux and Windows ran the production build gate including all 20 Service desk v1 scenarios in the 367 application tests. Ubuntu also ran ten disposable Supabase journeys. The phone job exercises fixtures. Live speech quality remains open.

Evidence comes from GitHub job and step results, the checked-in commands and a local rerun. The environment blocked the raw GitHub log download.

The real test suite runs first. Any failure stops the release command. Then `scripts/check-policy-gate.mjs` changes one expected refusal to a reply in a temporary test file. It requires a nonzero exit, 19 passes and the single expected failure before continuing. A skipped test, wrong failure or unexpected successful run aborts the release check. EX-03 earns one point for this CI evidence. The register now has 23 of 72 passes, with 49 open. A09 still requires an application-level check before profile promotion.

## Workflow checks · a446069 · 14 December 2026

On Linux with Node 24, `npm run check:release` passed type checking, lint, 367 tests in 52 files, SQL bundle validation, both npm audits with zero reported vulnerabilities, the production build and two Chromium launcher checks. The phone fixture suite passed eight checks and skipped two local speech engine checks.

All ten `npm run check:journey` cases passed using disposable Supabase, local mail and synthetic inference. The cloud Docker Auth health probe required the proxy workaround. App health, real local sign-ins and database reads were still checked. Earlier runs caught migration ordering and fact decision submission problems. The final rerun included both fixes.

- **OP-004 and EX-05** covered personalized and empty greetings, staged profile comparison, private preview, promotion, rollback and concurrent sessions with different versions. SQL tests also covered stale edits and workspace access. A09 still needs enforced policy checks.
- **OP-006 and OP-007** covered a rejected fact, a rare approved answer with citation among 500 items, withdrawal and quota boundaries. A31 remains open for uploaded documents.
- **OP-022 to OP-024 and EX-22** covered mocked form and CRM submissions, denied credentials, eight concurrent retries producing one review task, credential revocation, status, workspace isolation and request quotas. No external CRM, messages or calls were used.
- **EX-08, EX-14 and EX-21** covered an unverified booking despite positive sentiment, a stored review, five reconciled outcome categories and a downloadable diagnostic case. The exported query reproduced the missing slot classification against the local SQL function. It does not replay a provider call.

The register scores only these eleven new local acceptance results plus eleven earlier passes. Hosted schema checks are separate. Production deployment, live voice, payments, physical device checks, recovery rehearsal and independent launch review remain open.

### Hosted schema verification · 14 December 2026

[Read-only migration checks](continuation/check-supabase.sql) initially found the first 30 files present and the last four pending. The four new files were applied together after a disposable upgrade preserved a synthetic employee and conversation. The hosted transaction checked employee and conversation counts, version baselines, session references and restricted grants before commit. The follow-up found 34 of 34 migration markers, 84 matching function definitions and 858 matching schema properties including nullability. The PostgreSQL 17 comparison used column metadata for NOT NULL checks. The service role returned true for `launch_readiness_workflows()` in a read-only SQL transaction.

These are schema checks. The cloud network returned 403 while connecting to the hosted REST endpoint, so the external API path and deployed application health remain unverified. No website deployment was performed.

## Employee builder · 731d694 · 13 December 2026

A clean Linux install passed `npm run check:release` with type checking, lint,
357 tests in 48 files, SQL bundle validation, zero reported vulnerabilities
in both npm audits, a production build and two launcher browser tests.
Eight Python phone fixtures passed. Two speech engine checks were skipped.
The first launcher attempt overlapped with the journeys on local port 4173.
The suites need exclusive use of that port for their browser runs.

`npm run check:journey` passed six Chromium tests on the production build
against disposable local Supabase with 29 migrations, synthetic identities
and model fixtures. This cloud host needed the Docker health-probe
workaround described below. Local login and application health were exercised.

- The new case in `tests/journey/workspace.spec.ts` rejected a request for
  passwords, previewed an English and Telugu appointment receptionist, and
  checked for horizontal overflow at 360 and 1,440 pixels. It edited the name,
  greeting, voice style and requested fields. There were zero employees
  before saving. The saved row was a draft with no tools, no knowledge
  access and the widget disabled. The editor restored the saved fields.
- The browser supplied a synthetic Telugu transcript and intercepted speech
  output to inspect pitch, speed and greeting. Real dictation, pronunciation,
  carrier voice and live model behavior remain unverified. The builder uses
  local keyword rules. The capture schema guides the prompt and does not
  independently store contact records or enforce model compliance.
- SQL tests checked stale edits, manager access, invalid choices, older clients
  and clearing the fields. The register now gives OP-001 one point. OP-002
  remains partial with zero points. No deployment or hosted migration occurred.

## Local continuation after ebb66d4, 13 December 2026

The application and test code matched the clean Linux release copy. Node 24
passed type checking, lint, 351 tests in 47 files, the migration bundle check,
production and full npm advisory audits, production build and two Chromium
launcher tests. The phone bridge passed eight Python fixtures. English and
Telugu engine checks remained skipped. The new Python CI job has not run on
GitHub. No live service was activated.

Five additional Chromium tests passed with a disposable Supabase project,
28 ordered migrations, local mailbox and synthetic model endpoints. This
host required the documented CLI probe workaround. The tests verified
application health, real local authentication, recovery, PDF limits, cited
answers, a stored handoff, iframe restrictions and logout. The additional
workflows covered the following.

- The sandbox routed a test request, branched to a fictional CRM outage,
  reopened the original and rejected a cycle. It fit 360, 820 and 1,400 px
  viewports. The 20 policy cases passed locally. Changing one expected policy
  result in a separate copy caused a nonzero test exit.
- Browser fixtures reached the last of 1,001 employees and 1,001 documents,
  selected two recipients from a pool of 103 across a search, and reconciled
  two failed calls in a set of 53 with the detail and filtered CSV.
- A v1 settings export populated an unsaved new form with matching values
  and zero employees created. The offline calendar skipped a closed date and
  halted after opt-out. No campaign dispatch was exercised.
- SQL and mocked adapter tests verified an interrupted turn, late completion,
  conflicting requests and accepted, rejected and uncertain hangup results.
  A provider accepting a request does not prove that a call has ended.

The [continuation register](continuation/START-HERE.md) records ten passes
under the original 72 tests. Five are inherited local or fixture results.
OP-038, EX-02, EX-04, EX-07 and EX-17 now have local acceptance evidence.
OP-007 remains uncredited after retrieval repair because the full fact limit
contract still needs work. Live deployments, hosted migration, Windows CI,
real providers, speech quality and independent launch approval remain open.

## Local recovery review, 13 December 2026

The recovery candidate builds on `23c1a08`. The results below cover local
work on 25 core findings from the 41-finding assessment. They do not establish
production readiness. The 72-item blueprint has separate acceptance criteria.
Its last audited result remains 5 of 72 (6.94%). No requirement was removed or
rescored for the fixes below.

| Package and audit references | Evidence and limits |
| --- | --- |
| W01 · A01, A11 | Clean Linux install with Node 24.22.3 and npm 11.19.1. Both production and full npm audits found zero known vulnerabilities. The installed development dependencies include cross-spawn 7.1.2 and typescript-estree's minimatch 11.0.12. Windows is configured in CI and awaits a run. |
| W02 · A02, A13–A15, A23, A29 | SDK tests simulate an identity outage, OAuth return, recovery replay and a rejected cross-origin logout. Separate connections to disposable PostgreSQL submitted six copies of one turn, which reserved one slot. Twelve further distinct requests reserved seven and hit the limit five times, leaving exactly eight reservations. Tests cover the 16 KiB UTF-8 boundary, invalid proxy settings and digest separation. |
| W03 · A05, A16, A17, A26 | Schema and integrity tests exercise retained transcripts, permanent removal of an empty archive, failed and conflicting scope edits, and disabled triggers. Omitting the phone completion migration returned true from the old probe and false from the current one. All 27 migrations restored readiness. |
| W04 · A06, A08, A12, A20–A22 | Tests cover indexing retries, stale workers, embedding changes, continuous Unicode text, unrelated vectors and citation evidence. A database fixture found a rare fact in 500 items totaling 30,000 characters with a longest item of 1,000. The app permits larger content. Exact blueprint caps and real model relevance remain open. |
| W05 · A07, A19 | Database tests read the persisted receipt and single timeline entry after a handoff or booking without a subsequent application completion call. Handoff copy confirms a recorded request. External notification or calendar delivery still needs provider evidence. |
| W06 · A24, A25, A27, A39 | Component review in Chromium found 6.09∶1 guidance contrast, zero axe failures on four login and signup checks and 12 workspace switches across six widths. The three-run simulated mobile median LCP changed from 2,692 ms to 1,588 ms. These are lab measurements from the interface review. Field measurements and physical devices remain open. |
| W07 · A36 | Linux release checks passed typecheck, lint, 312 application tests in 43 files, SQL bundle consistency, both dependency audits, the production build and two Chromium widget launcher tests. |

Both additional Chromium journeys passed against the production build with
disposable Supabase Auth, local email, PostgreSQL and synthetic inference. The
owner created a workspace, indexed small, 1,736,274-byte and 5 MiB PDFs,
rejected a 5 MiB plus one byte file, and activated an employee. A separate
origin displayed the cited answer. A confirmed handoff appeared once in the
inbox and the transcript persisted. Chromium blocked the unlisted host.
Sign-out cleared access. Recovery through the local mailbox required a fresh
login and kept the same browser origin. The cloud host proxied the Auth
container probe, so this run used the CLI health workaround. Application
health, actual logins and database queries were still required and passed.

The phone bridge ran eight passing fixture tests. Two speech engine checks
were skipped because the English and Telugu engines were unavailable.

### Recovery rehearsal

A local PGlite snapshot with 26 migrations lacked the new health function.
After migration 27, readiness passed. Restoring the current snapshot and
restoring then upgrading the older snapshot both preserved the synthetic
workspace ID. The managed database, live rollback and backup policies remain
outside this rehearsal.

See the [launch checklist](launch-readiness.md) for required external evidence.
Keep voice, outbound campaigns, billing and vendor integrations outside this
release decision until their own acceptance checks pass.

## Text chat and widget release check, 8 December 2026

The application change in `4bbec86` passed 285 application tests across 40
files, TypeScript, lint, the migration bundle check and the production build.
The production dependency audit reported zero known vulnerabilities. Two
Chromium tests exercised the built widget script on a separate origin. Both a
head installation and an async body installation opened one launcher, retained
the message draft on close and reopen, and supported keyboard activation.

A separate production-mode rehearsal used an isolated Supabase database and a
loopback AI fixture. A synthetic owner signed in, created a workspace and
indexed a knowledge note. On a separate allowed website, a visitor opened the
widget and received an answer citing that note. The user and assistant messages
were stored in the conversation. Chromium blocked the iframe on an unlisted
website. The synthetic employee was archived and its test login disabled.

The configured app origin was localhost. The Cloud network policy blocked a
read-only request to the hosted Supabase project before it reached the service,
so the hosted server credential still needs verification. Google OAuth, live
inference and embeddings, a public HTTPS widget installation, and real-device
testing remain open. Follow the [launch checklist](launch-readiness.md).

## November verification

Verified on the development branch on 26–27 November 2026. The browser checks used
isolated PostgreSQL with pgvector, GoTrue, and PostgREST. The app used a local
fixture for chat and embeddings. Audio engine tests ran on loopback. Carrier,
Meta and Google Calendar responses were simulated. The configured Supabase
project received only read-only probes.

| Phase | Verified | Still open |
| --- | --- | --- |
| 1 · Foundation | Password signup and sign-in, workspace onboarding, sign-out, protected routing, and cross-workspace employee isolation in Chromium. The configured Google login route starts OAuth and includes the callback. | Live Google sign-in and sign-out with a user account. |
| 2 · Employees | Draft creation, activation, and widget settings through the editor. | Live workspace smoke test after configuration recovery. |
| 3 · Knowledge | Text note and text file ingestion, indexing, duplicate detection, retrieval and a visible source. | Live embeddings through Experiential Labs. |
| 4 · Central Brain | Chat used the indexed source. A handoff was recorded only after confirmation and appeared in Follow-ups. | Live model behavior. |
| 5 · Public chat and widget | Public chat in a fresh Chromium context. The widget loaded and answered inside an allowlisted cross-origin page. Chromium blocked a different origin. | Public deployment smoke test. |
| 6 · Security gates | Credential-free readiness reporting, tenant isolation, origin enforcement, and automated tests for database policies, validation, rate limits and confirmation. | Deployment configuration review. |
| 7 · Browser voice | Chromium with speech fixtures exercised editable dictation, reply playback controls and microphone-denial recovery. The phone bridge separately used real local speech engines. | Native continuous browser voice and interruption on a supported browser with live microphone access. |
| 8 · Phone | A simulated incoming Exotel call received a greeting and a grounded reply, ended, and appeared in Calls with its transcript. Eight phone bridge tests covered local English and Telugu audio, hangup, and outbound refusal. Application tests covered duplicate dispatch and uncertain outcomes. | An approved Indian Exotel line, live inbound and outbound calls, and live Telugu conversation quality. |
| 9 · WhatsApp | Staff approved a template send with a simulated Meta response. A signed customer reply delivered twice appeared once in the original conversation. | Approved Meta sender, template and live delivery. |
| 10 · Calendar | In the Playground, an appointment was proposed, confirmed, and verified against a simulated Google response. An overlapping booking was rejected. Automated tests covered calendar binding and lost-response recovery. | Live Google Calendar verification and scheduled reminders. |

## Configured environment

- The Supabase browser key passed the database health probe. The server-only
  service key returned HTTP 401. It must match the existing project before live
  Brain, indexing, and public chat can be verified.
- Experiential Labs auto-switch is enabled and the approved-model list is empty.
  Chat and embeddings require a valid provider configuration. Populate the list
  with models already approved for this workspace and its spending rules.
- Exotel, Meta and Google Calendar credentials for the corresponding live pilots
  are absent in this environment.

The audit refreshed the fresh-install SQL, fixed service-key readiness reporting,
and removed a redundant multipart attribute from the knowledge upload form. The
generated bundle applied to the isolated PostgreSQL database in one transaction.
TypeScript, lint, all 199 application tests, and the production build passed.

The Git history scan flagged one mocked API-key fixture and found no confirmed
secret. The Next.js and PostCSS patches cleared the production dependency audit.
The full dependency audit still reports a moderate development-only advisory in
the ESLint dependency chain, with no automatic fix on the current release line.

## Phase 11 regression check

The cumulative application suite passed 202 tests. In the isolated browser,
Phases 1–7 passed the earlier login, onboarding, grounded chat, handoff, public
widget, workspace isolation, and voice control checks. Phone, WhatsApp, and
calendar passed with the same kinds of simulated provider responses described
above.

The India campaign preview passed lead creation, normalized duplicate detection,
lead search, consent recording, draft review, approval, and rehearsal. A contact
who withdrew consent after approval was skipped. The run stayed in history after
reload and could not be repeated. Zero calls were placed. The dashboard, lead
list, campaign list, and campaign details fit a 390-pixel viewport. Database
tests also checked manager access, workspace isolation, stale updates, cancellation,
and invalid transitions. Live bulk dialing and the previously listed live
checks remain pending.

## Phase 12 analytics checkpoint

Read-only Analytics was verified in Chromium against the isolated database.
The owner could open the employee breakdown, switch between 7- and 90-day
reports, and inspect the underlying daily counts. A second workspace saw only
its own empty report, and the page fit a 390-pixel viewport. A completed import
with a 95-second duration contributed to the report. An import without a
duration contributed only to the coverage count, and a webhook leg was excluded.
Database tests also checked India midnight boundaries, verified customer-only
actions, and rejection of member and cross-workspace reads.

TypeScript, lint, the production build, and all 204 application tests passed.
The earlier browser checks through Phase 11 also passed with the same types of
fixtures. The analytics migration was applied to the isolated database. Live
analytics, provider usage metering, spend limits, and billing remain pending.

## Phase 12 provider usage checkpoint

In the isolated browser, a knowledge note and two Playground replies produced
rows for indexing, lookup, and chat using a simulated provider. The report
showed 62 chat input tokens and 7 output tokens with one of two output counts
reported. Indexing was attributed to the workspace and chat and lookup to the
employee. The report fit a 390-pixel viewport. Database tests verified
deduplication and workspace authorization. A mocked batch failure preserved
usage from an earlier completed embedding batch.

TypeScript, lint, the production build, and all 209 application tests passed.
Earlier workflows through Phase 11 also passed in the isolated browser with
the same kinds of fixtures. The provider usage migration was applied to the
isolated database. Live usage reconciliation, spend limits, and billing remain
pending.

## Phase 12 reconciliation checkpoint

The configured Experiential key could read a live settled usage entry and its
generation details. The gateway's two reads agreed on token counts. The live
Supabase project lacked the metering table and rejected its service credential,
so that check did not compare the gateway entry with a live app row.

The read-only command matched all 10 chat and embedding rows generated through
the isolated app against simulated settled responses. Tests covered workspace
scoping, older rows without IDs, incomplete counts, disagreements, and gateway
errors. TypeScript, lint, all 215 tests, and the production build passed. Live
app reconciliation, spend limits, and billing remain pending.

## Phase 12 spending policy checkpoint

In isolated Chromium, an uncapped key stopped a knowledge submission before a
document or embedding request was created. A suitable cap allowed indexing and
chat. An exhausted cap stopped both inference requests in a normal chat turn.
Free-only chat skipped embeddings and changed to a second `:free` alias after
the first one's allowance was exhausted. Automated tests covered a deliberate
retry of an indexing attempt rejected during dispatch.

The configured live key returned no cap, and its callable model catalog listed
no `:free` aliases. These were read-only checks. Activation of either policy
depends on the gateway configuration chosen by the workspace operator. TypeScript,
lint, all 230 tests, and the production build passed. Live billing remains pending.

## Phase 12 billing review checkpoint

The cost import read two simulated gateway pages and matched records generated
through the isolated app. It skipped an unrelated charge and imported zero rows
on a repeat run. Chromium showed the exact matched cost, separated external
estimates, switched billing months, and fit a 390-pixel viewport. A workspace
admin could not view the review. Database tests covered ambiguous IDs, unknown
prices, duplicate imports, and owner-only access. The access check uncovered an
existing workspace session issue where a visible teammate's membership could
supply the displayed role. Session and workspace selection now filter by the
signed-in user's ID. The database independently denied the admin's billing read.

TypeScript, lint, all 235 tests, and the production build passed. The live
gateway accepted a read-only settled usage request. The live app metering table
and a valid Supabase service key are still needed before importing live costs.
Customer pricing, invoices, and payments are pending.

## Phase 12 customer pricing draft checkpoint

In isolated Chromium, a workspace owner saved an INR rate card with separate
blank and zero rates. The example calculator withheld a subtotal when a rate
was missing and returned ₹19.81 before tax for known test rates. It fit a
390-pixel viewport. A stale tab and a save after switching workspaces were both
rejected, and a workspace admin could not open the rate form. Database tests
covered exact paise values, stale revisions, and owner-only workspace access.

TypeScript, lint, all 239 tests, and the production build passed. The migration
was applied to the isolated database. Live cost review still needs the missing
Supabase migrations and a valid service credential. Draft rates, invoicing, and
payments remain inactive.

## Phase 12 invoice preparation checkpoint

In isolated Chromium, a workspace owner approved a proposed rate revision and
prepared a draft from reviewed quantities. An unset rate blocked a draft
with usage for that activity. Explicit zero rates were accepted. The fixture
draft and text download both showed ₹19.81 before tax. Approving new rates
rejected a stale form and kept the earlier draft at its original amounts.
The preparation and detail screens fit a 390-pixel viewport. Admins, owners
of other workspaces, and signed-out visitors could not download it. Database
tests covered owner-only writes, exact paise calculation, stale approvals,
elapsed service periods, and safe replay of a draft request.

The cumulative browser rerun passed account signup, workspace isolation,
employee activation, text and file indexing, grounded chat, confirmed handoffs,
public chat and widget origin checks, and sign-out. Speech controls passed
with browser fixtures. Simulated phone, WhatsApp, and Calendar workflows
passed, as did campaign consent and rehearsal, analytics, and billing review.

TypeScript, lint, all 241 tests, the production build, and the generated
Supabase bundle check passed. The invoice migration ran in isolated PostgreSQL.
The configured Supabase service credential still returned HTTP 401, and the
configured project is awaiting live verification of its billing migrations.
Live reconciliation, tax invoice issuance, and payments remain open.

## Phase 13 workspace experience checkpoint

In isolated Chromium, reception, sales, and support templates filled the editable
profile fields. Changing a template retained the employee name, language, and
knowledge settings. Submitting created a private draft. A stale form could not
create an employee after a workspace switch. Light and dark themes fit a
390-pixel viewport, and the theme persisted on reload.

Conversations passed combined channel, status, and knowledge-gap filters,
including finding WhatsApp activity on its original thread. A transcript with
101 messages could be read across pages. Returning restored the selected list
filters. Malformed transcript IDs returned 404, another workspace could not
read the transcript, and sign-in resumed the requested employee page.

TypeScript, lint, 244 tests, the production build, and the generated SQL bundle
check passed. The cumulative preview covered account and employee setup, grounded
chat, voice controls with speech fixtures, public chat and widget origin checks,
phone, WhatsApp, and Calendar simulations, campaign rehearsals, analytics,
owner billing review, and invoice draft approval and download.

## Phase 14 launch readiness checkpoint

The isolated Next.js production build issued a fresh script nonce per request.
Chromium loaded the framework scripts, blocked an inline script without a nonce,
allowed the configured widget host, and blocked the unlisted one. Sign-in returned
to the requested workspace page. Google OAuth start returned a callback on the
expected origin. Completion with a live Google account remains pending.

The isolated schema probe passed and permitted only the service role. The health
route returned 200 for the complete fixture and 503 in tests with a missing
migration or an incomplete schema. The eleventh public session start in a
one-minute window returned 429, and an existing session still accepted a message.

TypeScript, lint, 251 application tests, the production build, and the SQL bundle
check passed. The full and production npm audits reported zero known
vulnerabilities after updating the lint tool's affected dependency. A redacted
Git history scan flagged the existing mocked test key.

The production-mode browser rerun covered Phases 1–13, including knowledge
indexing, grounded chat, handoffs, widget framing, speech controls with fixtures,
campaign rehearsal, analytics, billing, and the workspace themes and transcripts.
Phone, WhatsApp, and Calendar used simulated providers. The phone bridge passed
its six fixture tests. The two local speech-engine checks were skipped in this run.

The configured live Supabase project returned HTTP 200 for public health and 401
for the server credential. The launch migration was applied only to the isolated
database. Live staging validation and launch approval remain open. Follow the
[launch readiness guide](launch-readiness.md) for the remaining checks.

## Call conversation regression

In the isolated production build, simulated incoming calls and requested
callbacks advanced through three questions and one explicit closing. The latest
turn could be replayed by the bridge without creating another transcript entry.
A later turn received HTTP 409. Chromium exercised incoming, sales introduction
and requested callback rehearsals. The closing played once, stopped automatic
listening and offered a fresh rehearsal.

TypeScript, lint, 259 application tests and the production build passed. Eight
phone bridge fixture tests passed, including echo suppression, interruption,
and playback before closing. The two local speech-engine tests and live carrier
checks remain open.
