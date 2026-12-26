# Frontend asset provenance

| Asset | Origin and use |
| --- | --- |
| `src/components/site/workloom-scene.tsx` | Historical procedural canvas curves from `6eb101f`. The current homepage shows the rendered preview image and does not load the WebGL scene. The artwork uses code drawn within the repository. |
| `src/app/site.css` | The Workloom palette and stylesheet shipped in `6eb101f`. The review refined text contrast, targets, and the non-canvas view. |
| `src/components/site/workloom-demo.tsx` | Original synthetic examples from `6eb101f` and a local booking timeout fixture. The references use a `DEMO-` prefix. |
| `public/art/employee-switchboard.webp` | Inherited asset introduced in `ff83c15`. The current landing page uses the WebGL Workloom or its rendered scene preview. The asset was retained in the repository. |
| Geist Sans and Geist Mono | Existing local fonts from the locked `geist` 1.8.2 dependency. The installed package includes the SIL Open Font License. [Geist font project](https://github.com/vercel/geist-font) |

The initial V4 review added no external media, geometry, font, icon library or runtime dependency.

## WebGL site and workspace map

| Asset | Origin and use |
| --- | --- |
| `src/components/site/workloom-spatial.tsx` | Pointer interaction, visibility and animation timing for the live model. Retained in the repository; not loaded by the current homepage. |
| `src/components/site/workloom-instrument.ts` | Original revolved gate profiles, motor spindle, five signal paths, iris leaves and status lens. The studio reflections are generated from a small light map in code. Retained in the repository; not loaded by the current homepage. |
| `public/art/workloom-orbit.mp4` and four stage close-ups | Rendered from the same repository geometry in Chromium. The silent loop contains 288 frames at 24 fps. Retained assets; the homepage uses the still preview and icon cards. |
| `src/components/workspace/nav.tsx` | Hand-drawn path geometry for Calls, Workspace map, Leads, Campaigns and Billing, alongside the existing workspace icons. |
| `src/components/workspace/workspace-map-scene.tsx` | Original station geometry and layout generated from the workspace destinations available to the signed-in role. |
| `src/components/spatial/materials.ts` | Shared procedural chamfered tile profile authored for these scenes. |
| `public/art/workloom-preview.webp` | A raster capture of the actual Workloom scene rendered in Chromium. Used as the still homepage hero image on all screen sizes. |
| Three.js 0.187.0 | MIT-licensed WebGL renderer and geometry primitives. The workspace models use the Three.js rounded-box geometry helper and original shapes. [Three.js license](https://github.com/mrdoob/three.js/blob/dev/LICENSE) |

## Signed-in workspace

The 13 module objects are authored in `src/components/workspace/module-model.ts`. They use rounded solids, revolved profiles, extruded outlines and the studio reflection map shared with Workloom. Each object supplies its own navigation thumbnail, initial still and 36-angle WebP sheet in `public/art/workspace/`. These files were rendered directly from the model in Chromium. Original outline glyphs remain available in forced-color navigation.

Competitor research informed workflow choices. Scene geometry and composition were created for AI Employee OS.

## Spoken announcement fixture

`public/audio/clinic-sample.wav` is a 2.42-second synthetic English reading of the app's fictional clinic announcement. Generated locally with FFmpeg's Flite filter and the SLT voice at 16 kHz mono. The asset contains no customer recording. Used by the offline announcement player and reviewed-source browser test. There is no runtime dependency on FFmpeg.
