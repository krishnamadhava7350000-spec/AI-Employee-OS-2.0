# Frontend asset provenance

| Asset | Origin and use |
| --- | --- |
| `src/components/site/workloom-scene.tsx` | Procedural canvas curves, frame and receipt geometry from `6eb101f`. The review refined sizing and uncertain-outcome rendering. The artwork uses code drawn within the repository. |
| `src/app/site.css` | The Workloom palette and stylesheet shipped in `6eb101f`. The review refined text contrast, targets, and the non-canvas view. |
| `src/components/site/workloom-demo.tsx` | Original synthetic examples from `6eb101f` and a local booking timeout fixture. The references use a `DEMO-` prefix. |
| `public/art/employee-switchboard.webp` | Inherited asset introduced in `ff83c15`. The current landing page uses procedural canvas instead. The asset was retained in the repository. |
| Geist Sans and Geist Mono | Existing local fonts from the locked `geist` 1.8.2 dependency. The installed package includes the SIL Open Font License. [Geist font project](https://github.com/vercel/geist-font) |

The initial V4 review added no external media, geometry, font, icon library or runtime dependency.

## WebGL site and workspace map

| Asset | Origin and use |
| --- | --- |
| `src/components/site/workloom-spatial.tsx` | Original modeled arrangement of a beveled base, porcelain approval gates, copper seams, curved threads, and outcome receipts. The geometry is generated in code for the existing Workloom concept. |
| `src/components/workspace/workspace-map-scene.tsx` | Original station geometry and layout generated from the workspace destinations available to the signed-in role. |
| `src/components/spatial/materials.ts` | Shared procedural chamfered tile profile authored for these scenes. |
| Three.js 0.187.0 | MIT-licensed WebGL renderer and geometry primitives. The product scenes use no bundled examples or external model, texture, or audio assets. [Three.js license](https://github.com/mrdoob/three.js/blob/dev/LICENSE) |

Competitor research informed workflow choices. Scene geometry and composition were created for AI Employee OS.
