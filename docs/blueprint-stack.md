# Blueprint stack: Cloudflare and Supabase split

Source: AI Employee OS 2.0 Master Blueprint V4 (29 November 2026), pages 1, 28, 44 and 47.
The PDF is not stored in this repo. These rules are locked for this project.

## Where each layer runs

| Layer | Blueprint rule |
| --- | --- |
| UI | Next.js, TypeScript and Tailwind |
| Data | Supabase PostgreSQL, Auth, RLS and pgvector |
| Control plane (website and API) | Cloudflare Workers or an approved compatible host. No long-running media work at the edge. |
| Files | R2 or the existing approved store. Private access, short-lived signed links. |
| Realtime voice and media | Separate managed runtime (LiveKit Agents or Pipecat candidate). Mock until quota and cost are checked. |
| Phone bridge | Own runtime. The Python speech service does not move to the edge. |

Do not create a new repository or a new Supabase project.

## What exists in this repo today (27 December 2026)

- The Next.js app runs as a Node server. A local Workers build setup exists: Wrangler config, OpenNext adapter and `cf:*` scripts. Nothing is deployed, and no R2 bucket or R2 code exists. See [the Workers setup](cloudflare-workers.md).
- Supabase holds the database, RLS, pgvector, SQL functions, sign-in, sessions, invites and auth email.
- Knowledge uploads are extracted into database rows. No object storage is used.
- The only Cloudflare tie-in is the optional `cf-connecting-ip` value for `CHAT_CLIENT_IP_HEADER` in rate limits.
- No route uses the edge runtime.

## Guardrails

- No extra spend, push, deploy, production data change, paid service or key rotation without explicit owner approval.
- Check routes, versions, CI and the Cloudflare build before any stack change.
- Keep authorization and money limits outside the model. Treat web content as untrusted data.
- Do not claim a feature, parity or a test without evidence.

## Order of work for Cloudflare

1. Cloudflare proxy (DNS, TLS, cache) in front of the Node server. Free and low risk. Set `CHAT_CLIENT_IP_HEADER=cf-connecting-ip` only behind a proxy you trust. See the [host plan](cloudflare-proxy.md).
2. R2 only when files or recordings are stored as objects. Free tier: 10 GB-month, no data-transfer fee.
3. Workers hosting with the OpenNext adapter: local setup and production build are in place (see [the Workers setup](cloudflare-workers.md)). Deploy only after the owner approves the plan and a Cloudflare login is available. The free plan allows 100,000 requests per day but 10 ms CPU per request. The paid plan starts at about $5 per month.
