# Continue AI Employee OS 2.0

Use the GitHub branch `dev/project-login-verification` for this checkpoint. It includes the recovery and application changes through `342b095`. Preserve the existing Next.js, Supabase and phone implementation.

- [Antigravity prompt for this checkout](ANTIGRAVITY-PROMPT.txt)
- [Printable roadmap](AIOS-roadmap.pdf) and [filterable requirement tracker](AIOS-tracker.xlsx)
- [Original audit](audit-report.pdf) and [recovery assessment](recovery-plan.pdf)

The roadmap and tracker reflect the application checkpoint. The original audit and recovery assessment are historical snapshots. Follow the JSON registers for the latest evidence.

## Latest local speech results

See the [screenshots and results](AIOS-Telugu.pdf) and [setup and verification guide](../local-speech-checks.md). Revision `342b095` adds manager-only Telugu recording with explicit review, local speech recognition and streamed reply timing. The synthetic recording passed the browser workflow. A consenting speaker still needs to confirm it on a physical device. Fourteen broader synthetic probes produced 89 word edits over 102 reference words. Do not advertise multilingual readiness. The score is unchanged from `4950257`.

## Before editing

1. Confirm the source with `git status --short --branch` and `git rev-parse HEAD`. Run `git merge-base --is-ancestor 342b095 HEAD` to verify that the application checkpoint is included in a full checkout. If the workspace has new commits or edits, inspect them and keep them. Never reset, force push or replace another developer's work.
2. Read `AGENTS.md`, `README.md`, `docs/mvp-verification.md` and `docs/launch-readiness.md`. Run `node scripts/check-roadmap.mjs`. The register retains 48 original and 24 extension tests. Its fingerprint protects the original test wording. A passing register check only verifies internal consistency.
3. Review `docs/continuation/requirements.json` and `work-packages.json` for the next unverified item. `findings.json` uses historical source lines from 23c1a08. Recheck current code before relying on those lines. `frontend.json` tracks 26 separate design controls. Keep those and the 41 findings outside the 72-item denominator.
4. Read uploaded references as design material. Original functionality and visual assets take priority. Avoid copying vendor copy, branding, layouts or proprietary assets.
5. Continue locally. Keep the production database, credentials, linked projects and paid services untouched. Use invented identities and isolated test services. Ask for explicit approval before publishing, uploading, pushing, migrating a hosted project, sending external messages or using paid or live provider accounts.

## Current checkpoint · 23 December 2026 · working tree on `437f399`

- **Frozen acceptance register:** Remains **61 of 72 (84.72%)** with **11 open** (`OP-002`, `OP-009`, `OP-010`, `OP-011`, `OP-014`, `OP-016`, `OP-020`, `OP-042`, `OP-043`, `EX-09`, `EX-24`). Those 11 require real consenting human speech/mic captures, physical timing, legal notice review, or an authorized carrier sandbox and cannot be marked done from local simulations.
- **Unblocked local audit fixes implemented & verified:**
  - `A30` (`20261223100000_team_management_and_cleanup.sql`, `src/app/(workspace)/team/`, `src/app/(auth)/invite/`, `src/lib/email/invitation.ts`): Owner-only workspace invitations, email-bound token acceptance, revocation, expiry, role updates, removal, last-owner protection, an invitation link page, and invite email delivery through Supabase Auth's existing email path with a copyable-link fallback. Live inbox delivery is not verified.
  - `A38` (`20261223100000_team_management_and_cleanup.sql`): Dropped redundant `knowledge_chunks_document_idx` while keeping unique `(document_id, chunk_index)`.
  - `A09` (`src/lib/employee-policy-gate.ts`, `src/app/(workspace)/employees/actions.ts`): Enforced the 20-case deterministic policy gate and profile safety/screening on promotion, direct edits, and activation.
  - `A31` (`src/lib/knowledge/fact-candidates.ts`, `src/app/api/knowledge/facts/extract-pdf/route.ts`, `src/app/(workspace)/knowledge/facts/`): Added PDF candidate fact extraction and `'pdf'` provenance for per-fact review. Still partial; browser upload flow and multilingual extraction remain unverified.
  - Refreshed `scripts/export-handover.sh` orientation text so Codex/handover bundles reflect current Phases 1–14 accurately.
- **Hosted SQL applied:** With owner approval, migration #39 (`20261223100000_team_management_and_cleanup.sql` / `pending-migrations-20261223.sql`) was applied once to the hosted Supabase project on 26 December 2026. `launch_readiness_team_review()` returned `true`, and the signed-in `/team` page showed no pending-migration notice.
- **Local verification passed:** `check-roadmap.mjs`, `generate-supabase-bundle.mjs --check`, `tsc --noEmit`, `eslint .`, **61 test files / 424 tests** in Vitest (including all PGlite database tests), `scripts/check-policy-gate.mjs`, and `next build`.

## Previous checkpoint · 14 December 2026 · 342b095

The frozen register has **61 of 72 tests with scoped evidence (84.72%)** and **11 open**. At `61caa58`, 60 passed. Only OP-048 gained a point since then. Project-controlled temporary HTTPS staging passed restart, durable state, TLS and network policy checks. The table compares against the earlier 23-pass checkpoint. See [verification](../mvp-verification.md), [Operations studio](../operations-studio.md) and `git diff --name-only ef41cd0 342b095`. All 38 hosted migration markers were present after the approved upgrade. Never replay the fresh-install bundle on an existing project. Production remains on hold.

| Previous status | Count | Newly passed | Still open |
| --- | ---: | ---: | --- |
| Missing | 17 | 16 | OP-020 now partial |
| Partial | 25 | 21 | OP-002, OP-014, OP-042, EX-24 |
| Implemented but unverified | 1 | 0 | OP-011 |
| External dependency | 6 | 1 | OP-009, OP-010, OP-016, OP-043, EX-09 |

The previous 23 passes carry forward. Each new point applies only to the original acceptance test in the documented setting. A mock KYC check, for example, proves the ordering rule in the simulator. It does not give an employee a telephone number. Payments, automated campaigns, vendor integrations and production rollout require separate evidence.

## Next work sequence

1. **Speech verification**. OP-002, OP-009, OP-010, OP-011, EX-09 and EX-24 need consented speech, native reviewers and timed device output. Use the [evidence checklist](../external-verification.md). Allow 5–10 engineering days once the devices, adapters and reviewers are available.
2. **Carrier evidence**. OP-014, OP-016, OP-020, OP-042 and OP-043 need test endpoints, approved notices and independent screening. Estimate 7–15 engineering days for integration and verification plus external waiting time. Never infer permission from a test receipt.
3. **Release review**. Repeat the isolated OP-048 checks on the actual release candidate with the intended ingress, off-host backups and external alert delivery. Verify sustained load, restart, network policy, alerts, restore, rollback and real OAuth. Recheck W01–W07 and open audit findings on the same candidate. Estimate 4–9 engineering days for staging verification with infrastructure available. These estimates cover verification and release review. They exclude external waiting time and full commercialization.
4. **Keep separate work visible**. Require policy checks at promotion and direct edits under A09. Add safe role management under A30. Verify index changes on a disposable copy before any migration under A38. The 41 audit findings and 26 design controls are separate from the blueprint score.

## Reproduce the checks

Use a clean copy with no local environment files and no inherited production or provider variables. Node 24, npm and Chromium are required. Linux with local Docker is required for the disposable Supabase journeys. Staging also requires OpenSSL. Python 3.12 is the phone fixture target.

```sh
npm ci
npx playwright install --with-deps chromium
node scripts/check-roadmap.mjs
npm run check:release
npm run check:journey
npm run check:staging
python -m venv ../aios-phone-test
../aios-phone-test/bin/python -m pip install -r services/phone/requirements.txt
../aios-phone-test/bin/python -m unittest discover -s services/phone -v
../aios-phone-test/bin/python services/phone/benchmark.py
```

The release command includes both advisory audits, type checking, lint, the application tests, SQL bundle check, production build and Chromium launcher and offline worksheet tests. Run the customer journeys after that build. These use local mail, authentication, PostgREST and synthetic inference. The cloud run used the documented Docker health-probe workaround. Start with normal probes in a different environment. Never copy a production dotenv file to the test workspace. On Windows use the Python executable under `Scripts` in the virtual environment and run the Docker gate on Linux. A missing provider, engine or test prerequisite is a recorded blocker.

## Handoff for the next session

Run `git diff --name-only 61caa58 342b095` for the tested changes. The staging and consent code is in `9ed3802`, the timing tool in `7cada52` and the [offline worksheet](../voice-review.html) in `a62ddae`. The optional Telugu recording path and speech timing tool are in `342b095`. The next field test is OP-002. With a consenting Telugu speaker, dictate an invented brief, correct a word, generate the employee and confirm that the corrected text survives. Record failures and device details privately. Without reviewer access, continue the independent release checks above.

## End each work session

- Start with a failing acceptance case. Implement the smallest compatible change, test both success and failure, then run the release gates. Retain the original requirement and test wording. No partial credit, exclusions or replacement denominator.
- Update the item, evidence, next action and status in `requirements.json`. Store the command, scope, date, test location and real versus synthetic boundary. A changed feature loses credit if its acceptance regresses. A requirement can remain blocked while unrelated work proceeds.
- Keep the SQL bundle in sync with new migrations. Do not edit previously applied migration files. Record relevant architecture, setup and verification changes.
- Append a checkpoint to this file with the last tested Git revision, package, exact changed files, remaining blockers and next failing test. Keep local commits separate from shared branches. Never include credentials, customer data or private logs.
- If the session ends, start the next session with that checkpoint. Browser sessions, runtime containers, model memory and usage limits do not transfer between products. No background agent is installed by this handoff.

## Previous checkpoint · 13 December 2026

The application checkpoint includes base `23c1a08`, recovery `ebb66d4` and continuation `1511af8`. See the current verification log for results. The next task at that point was the bilingual appointment receptionist builder, addressed in the following checkpoint.

## Historical checkpoint · 13 December 2026 · 731d694

W11 OP-001 and A35 passed locally. The register records **11 of 72** original tests with evidence, leaving **61 open**. OP-002 still requires real speech. Deployment remains on hold. Run `git show --name-only 731d694` for the exact file list. See [verification](../mvp-verification.md) for test scope. The database needs pending migrations through `20261213143000_employee_brief.sql` before using this version. No hosted changes were made.

To see the change, sign in as a manager and open **Employees → New employee → Use example → Build draft**. Compare the [desktop](builder-1440.png) and [mobile](builder-360.png) captures of the preview panel.

## Historical checkpoint · 14 December 2026 · 0366c22

[GitHub Actions run 49198157287](https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0/actions/runs/49198157287) verified the 20 policy fixtures and rejection of an intentionally incorrect expectation on a disposable copy. This release check does not prevent a manager from promoting an employee profile.

The register records **23 of 72** original acceptance tests with evidence, leaving **49 open**. See [verification](../mvp-verification.md) and run `git diff --name-only 0e614a7 0366c22` for the exact file list. Migrations run through `20261213170000_outcome_reviews.sql`. Check the target before applying any pending files. Never replay the full bundle over an existing database.

Managers can test profile history and introductions under Employees, reviewed facts under Knowledge, intake under Leads and booking evidence under Conversations and Analytics. These tests use synthetic providers. Keep automated outreach, public deployment and live spending disabled. Start with W11 and A09 above.
