#!/usr/bin/env bash
# Export this project for handover to another developer or AI agent (Codex, ChatGPT, Claude).
#
# Produces, inside ./handover/:
#   1. AI-Employee-OS-FULL-CONTEXT.md   one text file: tree + full contents of every tracked source file
#   2. AI-Employee-OS-source-<date>.tar.gz   clean source snapshot (no node_modules, .next, .env.local, PDFs)
#   3. AI-Employee-OS-source-<date>.zip      same snapshot as a zip, when PowerShell is available
#
# Only files git tracks are exported, so secrets in .env.local (git-ignored) can never leak
# into the bundle. Uncommitted edits to tracked files ARE included, because the working tree is read.
#
# Usage:  bash scripts/export-handover.sh
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
STAMP="$(date +%Y-%m-%d)"
OUT="$ROOT/handover"
NAME="AI-Employee-OS-source-$STAMP"
BUNDLE="$OUT/AI-Employee-OS-FULL-CONTEXT.md"

command -v git >/dev/null || { echo "git is required" >&2; exit 1; }
mkdir -p "$OUT"

FILES=()
while IFS= read -r f; do FILES+=("$f"); done < <(git ls-files)

echo "Exporting ${#FILES[@]} tracked files from $ROOT"

# ---------------------------------------------------------------- huge text file
{
  cat <<EOF
# AI Employee OS — full source context (single file)

Generated: $(date -u '+%Y-%m-%d %H:%M UTC')
Repository: $(git rev-parse --abbrev-ref HEAD) @ $(git rev-parse --short HEAD)
Files: ${#FILES[@]}

This file is a complete, self-contained dump of the project source so a person or an
AI agent (Codex, ChatGPT, Claude) can work on the code without a Git connection.
Read sections in order: orientation, tree, then file contents.

Secrets are NOT included by design. Runtime values live in \`.env.local\` on the machine
that runs the app (.env.example below lists the variable names only). Ask the project
owner for the values; never commit them.

---

## 1. Orientation

Multi-tenant "AI Employee" SaaS on Next.js 15 (App Router) + Supabase (Postgres, Auth, RLS)
with a server-side chat pipeline ("Brain"), knowledge ingestion & fact review, browser voice,
phone bridge, WhatsApp/calendar pilots, leads/campaigns, billing drafts, and spatial workspace UI.

Check \`README.md\`, \`docs/IMPLEMENTATION_STATUS.md\`, \`docs/mvp-verification.md\`, and
\`docs/continuation/START-HERE.md\` for the exact current checkpoint and frozen acceptance register
(\`docs/continuation/requirements.json\`: 61/72 with 11 open items requiring external speech,
hardware timing, legal review, or carrier sandbox verification).

Ground rules for anyone editing this code:
- \`AGENTS.md\` and \`README.md\` define the honesty rules: never mark external/carrier/speech items
  done from simulations alone, and keep the 72 acceptance criteria wording and fingerprint intact.
- Never reset, drop or re-seed the live Supabase database. Apply only pending migrations in order.
- Never commit secrets. \`.env.local\` is git-ignored.
- Verification commands: \`node scripts/check-roadmap.mjs\`, \`npm run typecheck\`, \`npm run lint\`,
  \`npm run test\`, \`npm run build\`.

---

## 2. File tree

\`\`\`
EOF
  git ls-files
  cat <<'EOF'
```

---

## 3. File contents
EOF

  for f in "${FILES[@]}"; do
    [ -f "$f" ] || continue
    # skip binaries and empties
    if [ ! -s "$f" ]; then continue; fi
    if ! grep -Iq . "$f" 2>/dev/null; then continue; fi
    case "$f" in
      *.png|*.jpg|*.jpeg|*.gif|*.webp|*.ico|*.pdf|*.woff|*.woff2|*.ttf|*.zip|*.gz) continue;;
    esac
    lang=""
    case "$f" in
      *.ts|*.tsx) lang="ts";;
      *.js|*.mjs|*.cjs) lang="js";;
      *.json) lang="json";;
      *.sql) lang="sql";;
      *.css) lang="css";;
      *.md) lang="markdown";;
      *.sh) lang="bash";;
      *.mts) lang="ts";;
      *.yml|*.yaml) lang="yaml";;
    esac
    printf '\n### `%s`\n\n```%s\n' "$f" "$lang"
    cat "$f"
    printf '\n```\n'
  done

  cat <<'EOF'

---

## 4. What is NOT in this file

- Runtime secrets: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `EXPLABS_API_KEY`, `CHAT_IP_SALT`.
  Ask the owner. `SUPABASE_SERVICE_ROLE_KEY` must stay server-side only.
- The live Supabase project (database, auth users, storage). It is a cloud resource reached
  through the env vars above; the schema is reproducible from `supabase/migrations/*.sql`.
- `node_modules/`, `.next/` build output, and generated PDFs.
EOF
} > "$BUNDLE"

# ---------------------------------------------------------------- source archive
tar -czf "$OUT/$NAME.tar.gz" -T <(printf '%s\n' "${FILES[@]}")

# Compress-Archive flattens a list of full paths into bare filenames and CreateFromDirectory writes
# Windows separators, both of which break the archive. Stage the files, then write the archive by
# hand with POSIX entry names so it extracts identically on Windows, macOS and Linux.
if command -v powershell >/dev/null 2>&1; then
  STAGE="$OUT/.stage"
  rm -rf "$STAGE"; mkdir -p "$STAGE"
  for f in "${FILES[@]}"; do
    mkdir -p "$STAGE/$(dirname "$f")"
    cp "$f" "$STAGE/$f"
  done
  w() { cygpath -w "$1" 2>/dev/null || printf '%s' "$1"; }
  rm -f "$OUT/$NAME.zip"
  powershell -NoProfile -Command "
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    \$stage = '$(w "$STAGE")'
    \$zip = [System.IO.Compression.ZipFile]::Open('$(w "$OUT/$NAME.zip")', 'Create')
    Get-ChildItem -LiteralPath \$stage -Recurse -File -Force | ForEach-Object {
      \$rel = \$_.FullName.Substring(\$stage.Length).TrimStart('\','/').Replace('\','/')
      \$entry = \$zip.CreateEntry(\$rel, [System.IO.Compression.CompressionLevel]::Optimal)
      \$out = \$entry.Open()
      \$in = [System.IO.File]::OpenRead(\$_.FullName)
      \$in.CopyTo(\$out); \$in.Close(); \$out.Close()
    }
    \$zip.Dispose()
  "
  rm -rf "$STAGE"
fi

echo
echo "Wrote:"
ls -lh "$OUT" | sed 's/^/  /'
echo
echo "Next: read docs/HANDOVER-CONNECT.md for how to hand these to GitHub or Codex."
