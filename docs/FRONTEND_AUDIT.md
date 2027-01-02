# Frontend audit

Status: document review of this repository at `0d9eb2e`, branch `dev/project-login-verification`, on 2 January 2027.
This audit reads the code, routes and earlier recorded checks. It is not a new browser run.
The checklist is the frontend addendum in the master blueprint V4 (pages 40–48).

## Routes and blueprint surfaces

| Blueprint surface | Route in this repo | What exists | Open |
| --- | --- | --- | --- |
| Public landing | `/` | Workloom WebGL scene, sample job, receipt lens, 2D scene preview, HTML evidence fallback, pricing link | No comparative user study. No Lighthouse or Web Vitals field record. |
| Pricing | `/pricing` | Plan matrix | None recorded. |
| Sign-in and sign-up | `/login`, `/signup` | Auth pages with soft aurora background | Real OAuth on the release candidate is not checked. |
| Operations / Workloom | `/dashboard` | Overview with WebGL console, activity cards, deep-space glass in dark mode | Work streams by channel are not built. The task table is not built. |
| Workspace map | `/workspace-map` | 3D stations with role limits, link grid on small screens | None recorded. |
| Employee studio | `/employees`, `/employees/[id]`, `/employees/[id]/playground` | Builder, role templates, private playground dictation and playback, profile history | Immutable publish is a policy gate, not a visual editor. |
| Workflow lab | `/employees/[id]` workflow simulator | Editable graph, mock CRM outcomes, 20 recent runs | No graph editor with dragging. Nothing publishes. |
| Conversation replay | `/conversations/[id]` | Chronological event replay, action inspector, jump to evidence | Register marks EX-14 verified with local fixtures. This audit did not recheck it. |
| Knowledge atlas | `/knowledge`, `/knowledge/facts` | Filters, fact review | Register marks EX-19 verified with local fixtures. This audit did not recheck it. |
| Campaign console | `/campaigns`, `/leads` | Queue, filters, rehearsal | Charts and error breakdown are not built. |
| Evaluation lab | `/analytics`, employee **Profile history** | Counts for the selected period, profile compare and restore | Register marks EX-03 and EX-05 verified with local fixtures. Percentage rollout is still open. |
| Budget and integrations | `/billing`, `/settings` | Cost review, INR invoice drafts, settings | Payments and live billing are pending. |
| Intelligence and repair | none | `docs/COMPETITOR_INTELLIGENCE.md` and register only | Register marks EX-08 and EX-14 verified with local fixtures. No single screen was found for this surface. |
| Admin and mobile | `/team`, `/settings` | Owner invitations, roles, mobile **Switch section** menu | Real invite email delivery is not verified. |
| Calls | `/calls`, `/calls/studio` | **Test call studio** rehearsal tabs and Calls filters | Live carrier checks are blocked (OP-014, OP-016, OP-020). |
| Public employee and widget | `/e/[publicId]`, `/embed/[publicId]` | Text chat, embed iframe with origin allowlist | Live widget check and microphone fallback acceptance are open. |

## Stack and versions

- Next.js 15.5.31, React 19.1.10, TypeScript 5.9, Tailwind CSS 4.3.3.
- Three.js 0.187.0 for WebGL scenes. No React Three Fiber or drei.
- Geist 1.8.2 local fonts.
- Playwright 1.65.2, Chromium only in `playwright.config.ts`.
- Supabase for data, auth and RLS. The Next.js app runs as a Node server. OpenNext Cloudflare build setup exists; nothing is deployed and no R2 store exists.

## Assets

All geometry, models, renders and the spoken clinic sample are made in this repo. Licenses and origins are in [ASSET_PROVENANCE.md](ASSET_PROVENANCE.md). No competitor asset is copied.

## Accessibility and quality gaps

What exists:
- Skip focus ring `:focus-visible` with 2px accent outline.
- Reduced-motion rules in `globals.css`, `site.css` and `workspace.css`.
- WebGL fallback: scene preview, 36-angle WebP sheets, forced-color glyphs, HTML receipt.
- Text and actions work without JavaScript on the landing path.
- Earlier Chromium axe run reported 0 detected violations and 1 manual review item on one screen.

What is open:
- No recorded WCAG 2.2 AA full audit.
- No Firefox or WebKit run.
- No screen reader, keyboard-only or 200% zoom record for the full workspace.
- No real-device frame-rate or memory sample.
- No recorded Lighthouse score.
- No internal rubric score out of 100 and no 5-reviewer blind review.

## Earlier findings and rollback

The V4 review fixed demo playback state, motion-reduction play button, receipt states and canvas resize. Details are in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). The frontend changes add no dependency or schema change. Return to an earlier commit to roll back.
