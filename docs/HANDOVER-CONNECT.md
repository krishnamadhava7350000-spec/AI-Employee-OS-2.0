# Handover — connecting this project to GitHub, Codex, or neither

This document answers one question: **this project started in a folder on a Windows machine, with no
GitHub remote and no credentials configured. How does someone else (or Codex) get it, and how does it
actually run once they have it?** Route A was taken on 2026-11-20 (§0, §2); routes B and C remain
available for anyone who cannot reach the repository.

Read §1 to choose a route, then follow that route. §5 onwards is the part people forget: the code
travels, the credentials and the database do not.

---

## 0. Where things stand right now

| Item | Status |
| --- | --- |
| Local git repository | Yes — branch `main`, 11 commits, clean working tree |
| GitHub remote | `origin` → https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0.git, `main` tracking `origin/main` |
| Pushed | Yes — first push 2026-11-20, remote `main` matches local `main` |
| Credentials on this machine | No PAT, SSH key or `gh` CLI in the repository; the push authenticated through the Windows Git Credential Manager already configured for this machine. Nothing was written into the project. |
| GitHub CLI (`gh`) | Not installed |
| Node.js / npm on this machine | Not on `PATH` (Bun is available) — this does not affect the target machine |
| Supabase project | Live, in the cloud, schema already migrated |
| Secrets in the repository | None. `.env.local` is git-ignored and was never committed. |

The source, the schema and the docs are now on GitHub, and §3/§4 still give a path that needs no
repository at all. What never travelled, and still has to be handed over separately, is §5: the six
runtime values.

---

## 1. The four routes

| Route | Needs | What the other side gets | Best when |
| --- | --- | --- | --- |
| **A. GitHub → Codex cloud** | GitHub account, a PAT or SSH key, your approval to push | Full repo, branches, PRs, cloud task runs | You want an ongoing collaboration, not a one-off |
| **B. Codex CLI in this folder** | Nothing extra; the folder itself | The same files, read directly from disk | You just want an agent to work on the code locally |
| **C. Bundle upload (no repo, no CLI)** | The two files from `scripts/export-handover.sh` | Everything as text + an archive | The tool only accepts uploads/attachments |
| **D. Manual paste** | The PDF handbook + the prompt in §8 | Understanding, not edit access | You only want review or advice |

The important limitation, stated plainly: **no AI agent can connect itself to your Supabase project
by looking at the code.** The connection is four environment variables. §5 covers handing those over.

---

## 2. Route A — push to GitHub, then let Codex clone it

### 2.1 Create the empty repository — done

Created empty (no README, `.gitignore` or licence, so the first push had nothing to conflict with)
at https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0. An initialised repository is
worth avoiding: an auto-generated README makes the first push a merge.

### 2.2 Add the remote and push — done, keep for a second machine

What was actually run on this machine:

```bash
cd "C:/Users/krish/.config/freebuff-desktop/local-projects/428176c8-60ca-461b-916e-1abf281f2f5b/threads/093446abf0345dacd95f95475a5ed2c1c0f3a42d1d6688f2feeb4aa3b6b99097"

git remote add origin https://github.com/krishnamadhava7350000-spec/AI-Employee-OS-2.0.git
git ls-remote --heads origin        # empty output = empty repo, nothing to merge
git push -u origin main             # branch was already named main
```

The same sequence for a fresh clone on another machine is `git clone <url>`, then §9.

Authentication, pick one:

| Method | Setup |
| --- | --- |
| **GitHub CLI** | `winget install GitHub.cli`, then `gh auth login` (browser flow, no token to copy) |
| **Personal access token** | github.com → Settings → Developer settings → Fine-grained tokens → repo: contents read/write. Paste it as the password when git prompts |
| **SSH key** | `ssh-keygen -t ed25519 -C "you@example.com"`, add `~/.ssh/id_ed25519.pub` to GitHub → SSH keys, then use the `git@github.com:...` URL |

Before pushing, confirm what would go up:

```bash
git status --short
git ls-files | grep -i env      # must show only .env.example
```

A push is not reversible in the way a local commit is — a secret pushed once stays in history even
after deletion. The pre-push scan (`grep` for `eyJhbGciOi`, `sb_secret_`, `sk-`, `ghp_` across
`git ls-files` and all commits) was already run on this repository and came back clean.

### 2.3 Connect Codex to the repository

In Codex, connect your GitHub account and grant it access to that one repository (private repos need
explicit authorisation). Codex then clones the repo into its environment for each task — it does not
need the zip in §4, and it will not have `.env.local`.

Set the environment variables from §5 as **environment secrets** in Codex's environment settings,
never as files in the repo.

### 2.4 Before every push

Commit first — a push only carries commits, never uncommitted edits. Check both before pushing:

```bash
git status --short        # should be empty, or only git-ignored files
git ls-files | grep -i env   # must show only .env.example
```

---

## 3. Route B — no repository: point the agent at the folder

(Still valid even though Route A is done: it is the fallback when the agent has no GitHub access.)

If the goal is "someone works on this code", a repo is optional. Codex CLI (or any agent with
filesystem access) reads the folder directly:

```bash
cd "C:/Users/krish/.config/freebuff-desktop/local-projects/428176c8-60ca-461b-916e-1abf281f2f5b/threads/093446abf0345dacd95f95475a5ed2c1c0f3a42d1d6688f2feeb4aa3b6b99097"
codex            # or: claude, cursor, gemini — whichever agent you use
```

What it will find on its own: `AGENTS.md` and `README.md` (the rules it should follow), `src/`,
`tests/`, `supabase/migrations/`, `docs/`, `package.json`. That is enough to understand and change
the code.

What to tell it to ignore: `node_modules/`, `.next/`, `.env.local` (never print it), the PDFs.

If the folder has to move to another machine, copy it **without** `node_modules/` and `.next/`
(they are machine-specific and rebuilt by `npm ci`), but **with** `.env.local` if you want it to run
without re-entering secrets — or, safer, transfer `.env.local` separately and never in the same
share as the source.

---

## 4. Route C — bundle only (the "text interface" route)

This is the answer to "it's not possible to connect the repo directly". Run:

```bash
bash scripts/export-handover.sh
```

It writes three files into `handover/`:

| File | What it is | Use it for |
| --- | --- | --- |
| `AI-Employee-OS-FULL-CONTEXT.md` | One text file: orientation, file tree, and the **complete contents of every tracked source file** (~1 MB) | Upload as an attachment / knowledge file, or paste section by section |
| `AI-Employee-OS-source-<date>.tar.gz` | Clean source snapshot, same files, no `node_modules`, no secrets | Upload as a project archive where the tool accepts one |
| `AI-Employee-OS-source-<date>.zip` | The same snapshot as a zip | Windows/Explorer-friendly, ChatGPT/Codex file upload |

The export reads only `git ls-files`, so `.env.local`, `node_modules/`, `.next/` and the PDFs can
never end up in the bundle. Uncommitted edits to tracked files *are* included, because the working
tree is read, not the commit.

If a tool rejects the file for size, split it without losing content:

```bash
# 4 parts of roughly 250 KB each
split -b 250k -d handover/AI-Employee-OS-FULL-CONTEXT.md handover/context-part-
```

Then upload the parts in order and say "these four files are one document, read them in order".

Re-run the script after any change to keep the bundle current. `handover/` is git-ignored, so the
bundle never becomes part of the repository.

---

## 5. Secrets: how the new machine gets them

There are exactly six runtime values. They are **not** in the repo and must not be. Get them from
the services themselves:

| Variable | Where it comes from | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API → Project URL | Public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API → `anon` / publishable key | Public by design; RLS protects data |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role` | **Server-only.** Bypasses RLS. Treat like a database password |
| `NEXT_PUBLIC_SITE_URL` | You choose it (`http://localhost:3000` locally, your domain in production) | Used for auth redirects and origin checks |
| `EXPLABS_API_KEY` | The provider's dashboard | Leave **empty** to run in deterministic demo mode |
| `CHAT_IP_SALT` | Generate one: `openssl rand -hex 32` | Salt for hashed rate-limit buckets |

Delivery channels, in order of preference:

1. **Agent environment secrets** — paste them into Codex/CI environment settings. The agent sees them
   as env vars, never as files it might commit.
2. **A shared `.env.local` transferred out-of-band** — a password manager entry, or a direct file
   copy. Not email, not the repository, not a chat message.
3. **A secrets folder outside the repo** — e.g. `~/handover-secrets/.env.local`, moved separately
   from the source.

Create the file on the target machine from the tracked template:

```bash
cp .env.example .env.local
# then fill in the six values
```

Hard rules to pass on: never prefix the service-role key with `NEXT_PUBLIC_`; never print `.env.local`
into a chat or a log; never commit it. `.gitignore` already covers `.env` and `.env.*` while keeping
`.env.example` tracked.

**If the database password is unknown** (needed for `psql`, `supabase db push`, or direct migrations):
Supabase → Project Settings → Database → **Reset database password**. That changes it for everyone
already using it, so do it deliberately, not as a guess. Migrations are already applied — a new
machine normally needs no database access at all beyond the three API values above.

---

## 6. What does not travel with the code

| Thing | Why | How the new side gets it |
| --- | --- | --- |
| `.env.local` | Git-ignored on purpose | §5 |
| `node_modules/`, `.next/`, `tsconfig.tsbuildinfo` | Machine-specific build output | `npm ci` then `npm run build` |
| Live database rows, auth users, storage objects | They live inside your Supabase project | Reachable through the URL + keys; back up from the Supabase dashboard if a copy is needed |
| Auth dashboard settings (Site URL, redirect allow-list, email templates) | Supabase project configuration, not code | Re-enter in the dashboard, or read them off the current project |
| Applied migrations | Already in the database | Also in `supabase/migrations/*.sql` — reproducible, not re-appliable blindly |
| Provider account and its key | Third-party | §5 |

The database is the one thing that genuinely cannot be "handed over" by copying a folder. The
schema, policies, functions and seeds can be recreated from `supabase/migrations/` + `supabase/apply-all.sql`;
the **data** cannot, and must not be reset. Say this explicitly to whoever takes over.

---

## 7. The four connections, and how each is actually made

1. **Git ↔ GitHub** — `git remote add origin … && git push -u origin main` (§2). Nothing else.
2. **App ↔ Supabase** — three environment variables plus a database that is already migrated.
   No code change, no SDK login, no dashboard click at runtime.
3. **App ↔ AI provider** — `EXPLABS_API_KEY` (+ base URL/model, already defaulted in `.env.example`).
   Empty value = demo mode; that is a supported state, not a bug.
4. **Agent ↔ project** — Route A (repo), Route B (folder), or Route C (bundle). All three give the
   same source; only A gives push access.

---

## 8. Paste-ready prompt for Codex (or any agent)

> You are taking over a Next.js 15 (App Router) + Supabase project called "AI Employee OS".
> First read, in this order: `AGENTS.md`, `README.md`, `docs/CODEX-HANDOVER.md` if present, then
> `package.json`, `src/lib/`, `supabase/migrations/`.
>
> Ground rules:
> - Do not rebuild the project, do not create a replacement repository, do not touch git history.
> - Do not reset, drop, re-seed or migrate the live Supabase database. Migrations in
>   `supabase/migrations/` are already applied. Ask before any schema change.
> - Do not commit secrets. `.env.local` is git-ignored; never print its values. The service-role key
>   is server-only.
> - Phases 1-6 are implemented. Phase 7+ is planned, not built — do not describe planned work as done.
> - Verify with `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build` before
>   claiming a change works.
>
> Environment variables I will provide separately: `NEXT_PUBLIC_SUPABASE_URL`,
> `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`,
> `EXPLABS_API_KEY` (may be empty — demo mode is expected), `CHAT_IP_SALT`.
>
> Start by summarising the architecture, the current phase status, and the three riskiest things
> about this codebase — then wait for my instruction.

---

## 9. Verification on the receiving machine

Node.js 20 LTS or newer, then:

```bash
npm ci                 # lockfile is committed and is the source of truth
cp .env.example .env.local   # then fill the six values
npm run typecheck
npm run lint
npm run test           # 107 tests / 12 files at the time of handover
npm run build
npm run dev            # http://localhost:3000
```

Then check `GET /api/health`: it returns `200 ok` only when the database is reachable **and** a
provider is configured, otherwise `503 degraded`. In demo mode `503` is the correct answer.

On this machine only Bun is on `PATH`; the equivalent commands are `bun install`, `bun run typecheck`,
`bun run lint`, `bun run test`, `bun run build`, `bun run dev`.

---

## 10. Honest summary of what can and cannot be automatic

**Automatic:** exporting the entire source as a text bundle or archive, the file tree, the schema, the
docs, the verification commands. One script, no credentials.

**Needs you, once:** creating the GitHub repo, approving the push, pasting the six secret values into
the agent's environment, and re-entering Supabase's auth/dashboard settings if a second project is
created.

**Impossible by design:** an agent auto-connecting to your Supabase project from the code alone, or
recreating your live data. Whoever says otherwise is describing a credential you would first have to
give them.
