# V4 implementation review

## Signed-in workspace

7 December 2026

Opening the app after sign-in takes an existing member to Overview. The four physical keys on its WebGL console open Employees, Knowledge, Conversations and Follow-ups. Each destination also has a labeled activity card. New accounts see the console alongside the workspace creation form.

Thirteen workspace destinations have original models. Each page shows its section’s object on arrival, including nested pages such as employee setup, the Playground and conversation detail. Drag the model or use the rotation buttons. Browsers without WebGL use 36 pre-rendered angles of the same object. Reduced-motion preferences keep the initial pose still. The desktop sidebar and the mobile **Switch section** menu use matching thumbnails and retain the existing role restrictions.

Employee role templates show their functions through modeled objects. In conversation replay, stepping between events brings the selected message or action into a raised detail card. Both features use the existing form defaults and workspace records.

The production build, lint, typecheck and 282 tests passed. Chromium checks used a disposable local Supabase database with all 22 repository migrations. They exercised sign-in, workspace creation, all four console shortcuts, all 13 destinations, mobile menu navigation, role selection and conversation replay. The visuals were checked in both themes, with WebGL disabled on mobile and with JavaScript disabled for native page navigation. The captures contain synthetic records.

[Signed-in walkthrough](previews/workspace-tour.mp4) · [Overview](previews/workspace-dashboard.webp) · [Employee setup](previews/workspace-employee-setup.webp) · [Mobile menu](previews/workspace-mobile.webp)

## Animated Workloom and workspace navigation

30 November 2026

The homepage instrument turns on first view. Its ceramic and copper gates rotate around five signal paths. **Exploded view** separates the assembly, **Pause motion** holds its pose, and the four stage close-ups open the corresponding point in the sample job. The receipt lens and written evidence distinguish verified and uncertain outcomes. The ambient animation and the sample job have independent playback controls.

With WebGL disabled, the browser plays a silent 12-second render of the same assembly. Reduced-motion users get a still composition and can inspect the demo manually. The poster and native receipt disclosure also work with JavaScript disabled.

Calls uses a telephone handset and Conversations uses overlapping speech bubbles. The workspace map, leads and campaigns have their own symbols. The desktop sidebar, mobile navigation and workspace stations share each destination’s icon. Focus or hover lifts the selected 3D station.

**Verification.** Chromium with SwiftShader showed movement before input, a frozen image after Pause, rotation by drag and keyboard-accessible buttons, and the expanded assembly. Checks covered the film’s playback, pause and resume with WebGL disabled, offscreen pausing, reduced-motion rendering, context loss, four-stage navigation and the timeout receipt. The homepage fit six widths from 360 to 1920 pixels. The signed-in owner sidebar had 12 distinct glyphs. Map links had separate hit areas at 1040, 1150 and 1440 pixels. Temporary local accounts exercised owner, member and separate-workspace navigation. Typecheck, lint, the production build and all 280 tests passed.

[Browser tour](previews/workloom-tour.mp4) · [Homepage](previews/workloom-home.webp) · [Workspace menu](previews/workspace-menu.png)

## Full-width Workloom and conversation replay

30 November 2026

| Surface | What shipped |
| --- | --- |
| Homepage | **Work in. Proof out.** opens on a full-width scene with original chamfered gates, copper seams and a layered instrument base. Drag horizontally to rotate the rendered scene or use the rotation buttons. The scenario controls drive the same scene and its receipt. |
| Scene preview | A 31 kB capture of the rendered model is visible while the live scene loads and when WebGL is unavailable. The label changes to **Interactive 3D** when the renderer starts. The sample job and receipt stay available in HTML. |
| Conversation detail | **Conversation replay** combines the current transcript page and recent action timestamps. Select an event or use Previous and Next, then jump to the source message or action evidence. Only recorded approvals and outcomes appear. |
| Development setup | A fresh `npm ci` resolved the lockfile versions Next.js 15.5.29 and Three.js 0.187.0. A Windows preview report that reused a dependency junction showed Next.js 15.5.28. Its rendering mode was unverified. |

Lint, typecheck, the production build, and **280 tests across 39 files** passed. Chromium with SwiftShader verified rotation by pointer and button, the booking timeout receipt, context loss, the scene preview with WebGL disabled, an HTML receipt with JavaScript disabled, and layout at 360, 390, 768, 1024, 1440 and 1920 CSS pixels.

Local Supabase fixtures verified replay order, the jump to evidence, owner and member navigation, and denial of access from a different workspace. The fixtures were deleted after testing. No new migrations or external provider calls were required. Screenshots and the browser verification script are in `/workspace/scratch/workloom-redesign`.

## WebGL and workspace update

29 November 2026

- The public Workloom now runs as a procedural WebGL scene. The active thread follows the demo steps and the receipt changes with the stored simulation state. Visitors can switch between two viewing angles. The existing 2D drawing and HTML evidence remain available if WebGL is unavailable.
- The new `/workspace-map` shows the same destinations as workspace navigation, plus Billing for owners. Each station is a regular link. The map follows the workspace light or dark setting and switches to a link grid on small screens.
- Conversation detail now reads the latest 20 stored action records within the current workspace and conversation. It distinguishes pending approval, verified completion, failure and uncertainty. The panel shows timestamps and the internal action reference. It reads no provider payloads, tool arguments or raw errors.

Validated the production build in Chromium with SwiftShader WebGL and local Supabase fixture accounts. Tested both viewing angles, the timeout receipt, simulated WebGL context loss, disabled WebGL, reduced motion, and six viewport widths from 360px to 1920px. Verified theme switching, navigation from a 3D station, role-based destinations, and action evidence visibility for workspace members. A signed-in owner of a separate workspace could not open the fixture conversation. No external providers were invoked. Fixtures were deleted after the run.

Production build, lint, typecheck, and all 277 recorded repository tests passed. The homepage reports 112 kB of first-load JavaScript before the dynamically loaded spatial renderer. No migrations were required. The visual captures and browser verification script are in `/workspace/scratch/ai2-spatial-review`.

The broader parity gaps and staging requirements are tracked in [the feature audit](FEATURE_PARITY.md). The procedural geometry and library license are recorded in the [asset provenance](ASSET_PROVENANCE.md).

## Previous V4 review

### Repository reviewed

GitHub `main` pointed to `5e9cf7c`. The `dev/project-login-verification` branch first pointed to `f684865`, 73 commits ahead of `main`. During this review it advanced to `6eb101f` with a Workloom homepage redesign. That revision became the baseline. The visible refs did not identify the tool that produced it.

The baseline is Next.js 15.5.29, React 19, TypeScript, npm lockfile and Supabase. There are 22 ordered migrations, including RLS, action leases, calls, campaigns and billing drafts. A Python service handles the phone media bridge. The repository had no tracked GitHub Actions workflows or Cloudflare Workers deployment adapter.

The local `review/v4-workloom` branch starts at `6eb101f`. The upstream redesign was retained and a small patch fixes demonstrated issues. The earlier switchboard patch is archived outside the checkout in `/workspace/scratch/ai2-v4-review/superseded-switchboard` for comparison. No remote push, deployment, database migration, provider activation or live provider test was performed.

## Frontend scope

| Route | Evidence and disposition |
| --- | --- |
| `/` | The Workloom uses procedural canvas backed by an HTML step list. The patch adds a booking timeout, native evidence disclosure, consistent playback and reduced-motion behavior, and a text-readable receipt when JavaScript or canvas is unavailable. |
| `/dashboard`, `/employees`, `/employees/[id]/playground` | The reviewed branch already contains the overview, employee forms, role templates, and private text and voice testing. |
| `/conversations`, `/conversations/[id]` | Existing filters and transcript show recorded evidence and follow-up links. Versioned replay and regression export remain open. |
| `/e/[publicId]`, `/embed/[publicId]` | Existing public text paths have fixture coverage. Live widget and microphone fallback acceptance remain open. |
| `/calls`, `/campaigns`, `/leads`, `/analytics`, `/billing` | The branch contains pilot and rehearsal surfaces. The [feature audit](FEATURE_PARITY.md) identifies the dispatch, consent, reconciliation and live-provider checks. |

The upstream demo could cancel its pending animation frame on a step or scenario switch while leaving the control in Pause. Play also remained available when reduced motion was requested. The patch synchronizes the frame and playback state and keeps manual steps available with motion reduced. It distinguishes pending, verified, and uncertain receipts and reserves the success color and check mark for verified demo outcomes. A size observer tracks the canvas independently of animation, and the canvas buffer is resized only when dimensions change. Asset information is in the [provenance register](ASSET_PROVENANCE.md).

At the time of this earlier review, the real-time WebGL scene, immersive workspace editor, staging integration checks and comparative user study were open. No measured award-readiness score was assigned.

## Verification

Both `6eb101f` and the local patch were built and checked in separate working directories.

| Check | Result |
| --- | --- |
| `npm ci` | Installed the locked dependencies in the independent audit copy and the working checkout. |
| `npm run lint` and `npm run typecheck` | Passed in both directories. |
| `npm test -- --maxWorkers=3` | 277 passed across 38 files in both directories. |
| `NEXT_TELEMETRY_DISABLED=1 npm run build` | Passed in both directories. Rounded first-load JavaScript remained 110 kB for the homepage. |
| `npm audit --omit=dev` | Registry reported 0 production dependency vulnerabilities. |
| `node scripts/generate-supabase-bundle.mjs --check` | Passed. |
| `python -m unittest -v test_bridge` from `services/phone` with its declared requirements | Eight passed. Two tests requiring real English or Telugu speech engines were skipped. The parallel GitHub commit changed only frontend files. |

Playwright 1.65.1 used Chromium 156 with the production build. It reproduced the upstream playback issues and passed the patched scenario switch, step during playback, pause, resume, replay, reset, and motion preference changes. All four synthetic paths displayed the expected receipt only after completion. The booking timeout stayed uncertain. Native evidence disclosure worked with canvas disabled and for the default example with JavaScript disabled.

The demo fit 360, 390, 768, 1024, 1440 and 1920 CSS pixels without horizontal overflow and passed keyboard selection. The test recorded zero external browser requests or uncaught exceptions on the demo path. Axe reported 40 passed checks, zero detected violations and one check requiring manual review on the tested screen. Firefox, WebKit, assistive technology, device/network sampling and Web Vitals field measurements were outside this run.

Before and after captures at 390px and 1440px and the replayable browser script are in `/workspace/scratch/ai2-v4-review`.

## Review and rollback

The local work can be reviewed against `6eb101f`. Returning to that baseline restores the upstream Workloom. The patch introduces no dependency or schema changes. Combining the upstream development branch with `main` is a separate release decision.

Staging sign-in, widget behavior and live carrier, calendar, WhatsApp and gateway checks require an approved staging configuration and synthetic accounts. The [launch readiness guide](launch-readiness.md) lists those checks. The [72-row register](feature-status.json) tracks individual gaps and acceptance criteria.
