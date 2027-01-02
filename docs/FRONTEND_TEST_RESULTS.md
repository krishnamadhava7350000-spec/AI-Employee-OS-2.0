# Frontend test results

This page collects only checks that were run and recorded. A missing row means the check was not run, not that it passed.

## Recorded runs

| Date | Commit | Check | Result |
| --- | --- | --- | --- |
| 2 January 2027 | working tree on `dfe3714` | `bun run typecheck`, `bun run lint`, `bun run test -- --maxWorkers=3` (63 files, 434 tests), `bun run build` | Passed |
| 2 January 2027 | working tree on `dfe3714` | `scripts/check-roadmap.mjs`, `scripts/generate-supabase-bundle.mjs --check`, `scripts/check-policy-gate.mjs` | Passed. Register: 61 of 72, 11 open. |
| 2 January 2027 | working tree on `dfe3714` | `bun run test:browser`, Playwright Chromium on the production build | 5 passed in 51.3s |
| 1 January 2027 | working tree on `57c235d` | `bun run typecheck`, `bun run lint` after the tab-name fixes | Passed |
| 7 December 2026 | workspace update | Production build, lint, typecheck, 282 tests | Passed |
| 7 December 2026 | workspace update | Chromium checks on a disposable local Supabase database: sign-in, workspace creation, four console shortcuts, 13 destinations, mobile menu, role selection, conversation replay, both themes, WebGL off, JavaScript off | Passed |
| 30 November 2026 | Workloom and navigation | Typecheck, lint, production build, 280 tests in 39 files | Passed |
| 30 November 2026 | Workloom and navigation | Chromium with SwiftShader: motion before input, Pause, drag and keyboard rotation, film playback with WebGL off, reduced motion, context loss, four-stage navigation, timeout receipt, widths 360 to 1920px | Passed |
| 30 November 2026 | Workloom and replay | Chromium with SwiftShader: rotation, timeout receipt, context loss, static preview with WebGL off, HTML receipt with JavaScript off, six widths 360, 390, 768, 1024, 1440, 1920px | Passed |
| 30 November 2026 | Workloom and replay | Local Supabase fixtures: replay order, jump to evidence, owner and member navigation, denial from another workspace | Passed |
| 29 November 2026 | `6eb101f` and local patch | `npm ci`, lint, typecheck, `npm test` (277 tests in 38 files), production build, `npm audit --omit=dev` (0 production findings), bundle check | Passed |
| 29 November 2026 | V4 review | Playwright 1.65.1, Chromium 156 on production build: scenario switch, step, pause, resume, replay, reset, motion preference, four synthetic paths, uncertain booking timeout, evidence without canvas or JavaScript, widths 360 to 1920px, keyboard selection, zero external requests, zero uncaught errors | Passed |
| 29 November 2026 | V4 review | Axe on the tested homepage screen | 40 passed, 0 detected violations, 1 manual review item |

Earlier browser checks: `npm run test:browser` covers the public homepage, pricing, auth pages and redirects in `tests/browser/site-preview.spec.ts`, and the offline voice review worksheet in `voice-review.spec.ts`. Customer journeys live in `tests/journey/` and need Linux with Docker and local Supabase.

## Screenshots and captures

`docs/previews/` holds `workloom-home.webp`, `workloom-tour.mp4`, `workspace-dashboard.webp`, `workspace-employee-setup.webp`, `workspace-menu.png`, `workspace-mobile.webp` and `workspace-tour.mp4`. These use synthetic records. Other `docs/preview-*.png` files in the working folder are not tracked in git.

## Not run on the latest commit

- `tests/journey/` was not run on `dfe3714`. It needs Linux with local Docker and local Supabase. This includes `tests/journey/operations.spec.ts`, which was updated to the new tab names.
- The 11 open register items were not tested here. They need consenting speakers, native reviewers, real devices, legal review or a carrier sandbox.

## Open test gap: brain action concurrency

- RFC-BRAIN-001 has SQL guards, and `tests/verified-effects.test.ts` checks that one of two confirmations sent together wins. PGlite has one connection, so the two statements run one after the other. A true parallel two-worker confirmation test on two database connections is still needed. Run it against a real local Postgres (for example with Docker), not against the hosted project. This gap does not block local backup pushes.

## Open checks from the blueprint addendum

- Firefox and WebKit runs. Playwright is set to Chromium only.
- Real-device sampling for frame rate and memory.
- Core Web Vitals field data and recorded Lighthouse mobile runs (three runs, median, target Performance ≥ 90 and accessibility ≥ 95).
- Screen reader, keyboard-only, 200% zoom and no-GPU coverage for the whole workspace.
- 3D load size check against 1.5 MB desktop and 750 KB mobile targets.
- Visual comparison against selected references.
- Internal rubric score with at least 5 independent reviewers (target ≥ 90 of 100).
- Live staging and real OAuth checks.
