# Frontend asset provenance

| Asset | Origin and use |
| --- | --- |
| `src/components/site/workloom-scene.tsx` | Procedural canvas curves, frame and receipt geometry from `6eb101f`. The review refined sizing and uncertain-outcome rendering. The artwork uses code drawn within the repository. |
| `src/app/site.css` | The Workloom palette and stylesheet shipped in `6eb101f`. The review refined text contrast, targets, and the non-canvas view. |
| `src/components/site/workloom-demo.tsx` | Original synthetic examples from `6eb101f` and a local booking timeout fixture. The references use a `DEMO-` prefix. |
| `public/art/employee-switchboard.webp` | Inherited asset introduced in `ff83c15`. The current landing page uses procedural canvas instead. The asset was retained in the repository. |
| Geist Sans and Geist Mono | Existing local fonts from the locked `geist` 1.8.2 dependency. The installed package includes the SIL Open Font License. [Geist font project](https://github.com/vercel/geist-font) |

The review added no external media, geometry, font, icon library or runtime dependency.
