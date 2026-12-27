# Host plan: Cloudflare proxy in front of the Node server

Status: **plan only, nothing deployed.** (27 December 2026)

Goal: Cloudflare provides DNS, TLS and caching in front of the existing Node server.
The Node server stays private. Supabase stays where it is.

## 1. DNS and TLS

- Add the domain to Cloudflare. Create a proxied (orange cloud) A or AAAA record for the app origin.
- Set SSL/TLS mode to **Full (strict)**. The origin needs a valid certificate on port 443.
- Turn on HSTS only after HTTPS is verified.
- Allow inbound traffic to the origin only from Cloudflare, if the host firewall supports it.

## 2. Cache

Cache static files only: `/_next/static/*`, images and fonts under `/art/*` and `public/`.
Bypass cache for everything else: all HTML pages, `/api/*`, `/auth/*`, `/embed/*` and `/e/*`.

- Do not use "Cache Everything". Production HTML carries a per-request script nonce and the app sends
  `Cache-Control: private, no-store`.
- Do not enable Rocket Loader or Auto Minify. They change HTML and scripts and can break the CSP nonce.
- Cloudflare passes `Host` and `X-Forwarded-Proto: https` by default. Do not add header rewrite rules.

## 3. Exact env changes on the Node server

| Variable | Change | Why |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Set to the public HTTPS origin served through Cloudflare, for example `https://app.example.com` | Auth redirects, links and origin checks |
| `CHAT_CLIENT_IP_HEADER` | Set to `cf-connecting-ip` | Per-visitor rate limits. Cloudflare overwrites this header. |
| `CHAT_IP_SALT` | Set a new random secret of at least 32 characters, for example `openssl rand -hex 64` | Required in production when a trusted header is set. Health returns 503 `invalid_chat_ip_config` if it is missing or short. |

All other variables stay the same: Supabase URL and keys, gateway key, phone, WhatsApp and Google
settings. Restart the Node server after the change.

## 4. Supabase settings that change

These live in the Supabase dashboard, not in the app or Cloudflare:

- Authentication → URL Configuration: set Site URL to the public HTTPS origin.
- Add `https://app.example.com/auth/callback` and `https://app.example.com/auth/recovery` to the redirect list.
- Keep the local `http://localhost:3000` entries for local work.
- Google OAuth redirect stays `https://<project-ref>.supabase.co/auth/v1/callback`.
- No new migration and no new Supabase project.

## 5. What stays on Supabase

Database, RLS, pgvector, SQL functions, sign-in and sessions, invites, and auth email.
Cloudflare stores no application data.

## 6. What stays on the Node server

All pages, API routes, the Python phone bridge and provider calls. Cloudflare only forwards traffic.

## 7. Checks before cutover (not done)

- `GET https://app.example.com/api/health` returns 200 with `environment: ok`, `database: reachable`,
  `schema: ready` and `providers: available`.
- Sign-in, auth callback and password recovery work on the new origin.
- HTML responses show `Cache-Control: private, no-store` and a CSP nonce. Cloudflare reports them as
  dynamic, not `HIT`.
- Two different visitors get separate rate-limit buckets.
- A 5 MiB PDF uploads through the proxy.
- Rollback: switch the DNS record to DNS only (gray cloud) or point it back to the old host.
  Keep the old origin reachable during cutover.
