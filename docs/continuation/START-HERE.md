# Continue AI Employee OS 2.0

Use the GitHub branch `dev/project-login-verification` for this checkpoint. It includes the recovery and application changes through `1511af8`. Preserve the existing Next.js, Supabase and phone implementation.

- [Antigravity prompt for this checkout](ANTIGRAVITY-PROMPT.txt)
- [Printable roadmap](AIOS-roadmap.pdf) and [filterable requirement tracker](AIOS-tracker.xlsx)
- [Original audit](audit-report.pdf) and [recovery assessment](recovery-plan.pdf)

These reports are dated snapshots. The roadmap was generated before the GitHub push. Its bundle instructions apply to the offline handoff. A checkout containing this revision already includes the application changes.

## Before editing

1. Confirm the source with `git status --short --branch` and `git rev-parse HEAD`. Run `git merge-base --is-ancestor 1511af8 HEAD` to verify that the application checkpoint is included in a full checkout. If the workspace has new commits or edits, inspect them and keep them. Never reset, force push or replace another developer's work.
2. Read `AGENTS.md`, `README.md`, `docs/mvp-verification.md` and `docs/launch-readiness.md`. Run `node scripts/check-roadmap.mjs`. The register retains 48 original and 24 extension tests. Its fingerprint protects the original test wording. A passing register check only verifies internal consistency.
3. Review `docs/continuation/requirements.json` and `work-packages.json` for the next unverified item. `findings.json` uses historical source lines from 23c1a08. Recheck current code before relying on those lines. `frontend.json` tracks 26 separate design controls. Keep those and the 41 findings outside the 72-item denominator.
4. Read uploaded references as design material. Original functionality and visual assets take priority. Avoid copying vendor copy, branding, layouts or proprietary assets.
5. Continue locally. Keep the production database, credentials, linked projects and paid services untouched. Use invented identities and isolated test services. Ask for explicit approval before publishing, uploading, pushing, migrating a hosted project, sending external messages or using paid or live provider accounts.

## First work sequence

- **W11, OP-001 and A09.** Start from `src/components/workspace/employee-setup.tsx` and `src/lib/validation/employee-spec.ts`. Create a typed job-brief draft using a deterministic local adapter. Keep name, script, voice choice and capture fields editable. Enforce the existing tool and knowledge permissions. Verify the new draft in Chromium and ensure nothing activates without review. Add immutable revisions, pin sessions to one revision, test two simultaneous editors and rehearse rollback before live trials.
- **W08, A30 and A38.** Implement manager-only invitations and role changes with revocation, expiry, audit and last-owner protection. Exercise two isolated tenants. Compare the duplicate index and its unique counterpart on disposable data before proposing a migration.
- **W04 and W12, OP-005 through OP-007.** Add a separate, bounded collection of approved facts. Preserve existing file support. Check 999, 1,000 and 1,001 characters, 499, 500 and 501 items, and 29,999, 30,000 and 30,001 characters. Reject unapproved or removed facts. Ask for an obscure approved fact, inspect the citation and verify abstention with an unrelated query.
- **W10 and W13.** Add authenticated tenant lead intake and status isolation, deduplication, rate limits and the queue. Reuse `src/lib/simulation/schedule.ts` only after persisting configuration and consent. A dry run cannot dial. Require a transactional reservation, account suppression and carrier screening before considering any live dispatch. Use a virtual clock and mocked ledger and provider for all development.
- **W09, W14, W15, W16.** Continue voice recovery and measurements, vendor contracts, workspace authoring and cross-channel automation using the package dependencies. Keep voice, KYC, real payments, number provisioning, public acquisition and external integrations behind separate acceptance gates. Continue independent local work when an external gate blocks one row.
- **W07 runs throughout.** Recheck earlier phases on the same revision. Only a release owner can approve the exact candidate after external evidence is available. Do not treat passing tests as approval.

## Reproduce the checks

Use a clean copy with no local environment files and no inherited production or provider variables. Node 24, npm and Chromium are required. Linux with Docker is required for the disposable Supabase journeys. Python 3.12 is the phone fixture target.

```sh
npm ci
npx playwright install --with-deps chromium
node scripts/check-roadmap.mjs
npm run check:release
npm run check:journey
python -m venv ../aios-phone-test
../aios-phone-test/bin/python -m pip install -r services/phone/requirements.txt
../aios-phone-test/bin/python -m unittest discover -s services/phone -v
```

The release command includes both advisory audits, type checking, lint, the application tests, SQL bundle check, production build and Chromium launcher tests. Run the customer journeys after that build. These use local mail, authentication, PostgREST and synthetic inference. The cloud run used the documented Docker health-probe workaround. Start with normal probes in a different environment. Never copy a production dotenv file to the test workspace. On Windows use the Python executable under `Scripts` in the virtual environment and run the Docker gate on Linux. A missing provider, engine or test prerequisite is a recorded blocker.

## End each work session

- Start with a failing acceptance case. Implement the smallest compatible change, test both success and failure, then run the release gates. Retain the original requirement and test wording. No partial credit, exclusions or replacement denominator.
- Update the item, evidence, next action and status in `requirements.json`. Store the command, scope, date, test location and real versus synthetic boundary. A changed feature loses credit if its acceptance regresses. A requirement can remain blocked while unrelated work proceeds.
- Keep the SQL bundle in sync with new migrations. Do not edit previously applied migration files. Record relevant architecture, setup and verification changes.
- Append a checkpoint to this file with the last tested Git revision, package, exact changed files, remaining blockers and next failing test. Keep local commits separate from shared branches. Never include credentials, customer data or private logs.
- If the session ends, start the next session with that checkpoint. Browser sessions, runtime containers, model memory and usage limits do not transfer between products. No background agent is installed by this handoff.

## Current checkpoint · 13 December 2026

The application checkpoint includes base `23c1a08`, recovery `ebb66d4` and continuation `1511af8`. See the current verification log for results. The next independent development task is W11 OP-001. Start with a fixture for a bilingual appointment receptionist and an assertion that editing the draft cannot enable a new provider, contact a customer or change an active revision.
