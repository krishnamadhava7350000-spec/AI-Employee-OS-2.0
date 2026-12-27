# Cloudflare Workers setup (local build only)

Status as of 27 December 2026: local build setup is in place and the production build passes.
Nothing is deployed. No Cloudflare login was used. No R2 bucket, cache binding, queue or cron exists.

This setup is only files in this repo and tools on this computer. It does not need a Cloudflare
account. No Cloudflare account or Cloudflare service is connected to this project.

## What was added

- `@opennextjs/cloudflare` 1.21.2 and `wrangler` 4.177.0 as dev dependencies.
- Next.js 15.5.31 (was 15.5.29) and matching `eslint-config-next`. The adapter requires
  Next `>=15.5.31 <16` or `>=16.5.2`.
- `wrangler.jsonc`: Worker name `ai-employee-os`, `nodejs_compat` and `global_fetch_strictly_public`
  flags, compatibility date `2026-12-27`, and the static assets binding.
- `open-next.config.ts`: default Cloudflare config with no incremental cache.
- `public/_headers`: long cache for `/_next/static/*`.
- `package.json` scripts: `cf:build`, `cf:preview`, `cf:deploy`.
- `overrides` for `terser` and `vite` so `npm audit` stays clean.
- `.open-next/`, `.wrangler/` and `.dev.vars*` are ignored by git.

## Commands

```bash
npm run cf:build     # production build into .open-next/ (runs next build, then the adapter)
npm run cf:preview   # build, then serve locally in the Workers runtime (Wrangler)
npm run cf:deploy    # build, then deploy. Do not run until the owner approves.
```

On a normal machine with Node 24 and npm, `npm run cf:build` is enough.
On the Freebuff Windows machine, Node and npm are not on PATH. The check used the Node 24
bundled with Freebuff Desktop, the bundled VC++ runtime DLLs, and a temporary `npm.cmd` shim.
That shim is not part of the repo.

## Runtime configuration (not set yet)

The Worker needs the same runtime values as the Node server. Set secrets with
`wrangler secret put NAME`. For local preview, put them in `.dev.vars` (git-ignored).

- Required: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `EXPLABS_API_KEY`, `CHAT_IP_SALT`.
- Put the `NEXT_PUBLIC_*` values in the build environment too, because Next.js inlines them.
- On Workers, Cloudflare sets `cf-connecting-ip`. In production, set
  `CHAT_CLIENT_IP_HEADER=cf-connecting-ip` and a `CHAT_IP_SALT` of at least 32 characters.
  Without the salt, `/api/health` returns 503 with `invalid_chat_ip_config`.
- Supabase dashboard redirect URLs must include the final HTTPS origin (see
  [the proxy host plan](cloudflare-proxy.md) for the list).

## What does not run on Workers

- There is no R2 storage and no incremental cache. Knowledge uploads still go to Supabase rows.
- The Python phone and speech bridge is a separate service. It is not part of this Worker build.
- No background jobs, queues or cron triggers are configured.

## Check results

- `tsc --noEmit`: pass.
- `eslint .`: pass.
- `npm test -- --maxWorkers=3`: 63 files, 434 tests passed.
- `npm audit --omit=dev` and `npm audit`: 0 vulnerabilities.
- `npm run cf:build`: exit 0. Next.js 15.5.31, `@opennextjs/cloudflare` 1.21.2,
  `@opennextjs/aws` 4.3.1. Output: `.open-next/worker.js` and `.open-next/assets`.
  The OpenNext CLI prints a warning that Windows is not fully supported.
- Bundle sizes: server handler `handler.mjs` is 8.3 MB raw, about 2.1 MB gzipped.
  Static assets are 5.1 MB. Middleware output is about 800 KB.
- Local preview on 27 December 2026: `wrangler dev --ip 127.0.0.1 --port 8787` with the built
  `.open-next/` output and `.env.local` loaded as secrets. `GET /`, `GET /login` and
  `GET /api/health` returned 200 (health: all checks ok). Static assets and images returned 200
  with the cache header from `public/_headers`. The home page loaded in the browser with no
  console errors. Wrangler logged local `SQLITE_CANTOPEN` tracing errors; responses were still
  200. `cf:preview` (the wrapper that rebuilds first) was not run.
- Not checked: deploy, Worker CPU and size on a real Cloudflare
  account. The Workers free plan allows 100,000 requests per day and 10 ms CPU per request, so a
  real deploy will likely need the paid plan (about $5 per month). Get owner approval first.
