# Design system

How the site and workspace look today. Source files: `src/app/globals.css`, `src/app/(workspace)/workspace.css`, `src/app/site.css`.
The blueprint addendum (pages 40–48) is the guide. The project keeps a teal and sage palette, not the raw addendum values.

## Colour tokens

Dark is the base in `globals.css` (`@theme`):

| Token | Value | Use |
| --- | --- | --- |
| `--color-canvas` | `#101819` | Page background |
| `--color-raised`, `--color-raised-2` | `#182324`, `#203031` | Panels and nested panels |
| `--color-field` | `#111c1e` | Inputs |
| `--color-line`, `--color-line-strong` | `#304142`, `#526563` | Borders. Workspace dark raises strong to `#5d7573` for 3:1 contrast. |
| `--color-ink`, `--color-muted`, `--color-faint` | `#f3f4e9`, `#bac9c6`, `#a1b4b0` | Text |
| `--color-accent`, `--color-accent-hover`, `--color-accent-dim` | `#a8e8cd`, `#c4f4e0`, `#70be9e` | Teal accent |
| `--color-accent-ink` | `#122b23` | Text on accent |
| `--color-warning`, `--color-danger`, `--color-success` | `#f7c896`, `#ff9a8a`, `#a8e8cd` | State colours. Never use colour alone. |

Light theme lives on `.workspace[data-theme="light"]`:

| Token | Value |
| --- | --- |
| `--color-canvas` | `#f2f1eb` (porcelain) |
| `--color-raised`, `--color-raised-2` | `#fffef9`, `#eaece4` |
| `--color-field` | `#fafaf4` |
| `--color-line`, `--color-line-strong` | `#d1d6ca`, `#89988e` |
| `--color-ink`, `--color-muted`, `--color-faint` | `#1d2a29`, `#465a54`, `#53665f` |
| `--color-accent`, `--color-accent-hover`, `--color-accent-dim` | `#286653`, `#1b5143`, `#4e806b` |
| `--color-accent-ink` | `#fffef6` |

Public site tokens are in `site.css` (ink, muted, accent). Copper `#b46d42` appears only as a soft glow accent in workspace backgrounds.

## Shape and type

- `--radius-control: 0.55rem` is the one button and control radius.
- `--radius-card: 1rem` for panels. Badges and pills use `999px`.
- Geist Sans for text and Geist Mono for IDs, badges and eyebrows. No web font request; fonts come from the local `geist` package (SIL Open Font License).
- Common classes: `.shell` (max width 1180px), `.eyebrow`, `.panel`, `.panel-head`, `.badge`, `.filter-bar`, `.filter-head`.

## Motion

- Motion runs only inside `@media (prefers-reduced-motion: no-preference)`.
- Workspace page-change motion uses separate timing for laptop and phone.
- Landing: Pause motion, replay, step controls and a silent 12-second render when WebGL is off.
- No scroll hijacking, autoplay audio or mandatory splash.

## 3D and fallback

- 3D objects appear on the public landing and in workspace page headers and navigation only. Forms stay flat.
- Each of 13 workspace destinations has one model in `src/components/workspace/module-model.ts` and renders in `public/art/workspace/`.
- Fallback order: live WebGL, then pre-rendered WebP, then plain HTML and icons.
- The spoken announcement sample `public/audio/clinic-sample.wav` is synthetic and plays only on user action.

## Open

- No single written contrast table for every token pair.
- No formal component list with sizes and states beyond the CSS classes.
- No icon or illustration library; icons are hand-drawn in `nav.tsx` and module files.
- The addendum's copper and jade roles are mapped to the current teal palette; a full rename of tokens was not done.
