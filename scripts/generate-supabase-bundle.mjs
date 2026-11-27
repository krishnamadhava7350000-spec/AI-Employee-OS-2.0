import { readFile, readdir, writeFile } from "node:fs/promises";

const migrations = new URL("../supabase/migrations/", import.meta.url);
const output = new URL("../supabase/apply-all.sql", import.meta.url);
const header = `-- AI Employee OS — complete schema for an empty database.
-- Generated from supabase/migrations/*.sql in filename order.
-- Regenerate with node scripts/generate-supabase-bundle.mjs.
-- Existing databases should apply only their pending migrations.

begin;
`;
const filenames = (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort();
const sections = await Promise.all(filenames.map(async (filename) =>
  `-- ============================================================
-- ${filename}
-- ============================================================

${(await readFile(new URL(filename, migrations), "utf8")).trimEnd()}`
));
const sql = [header, ...sections, "commit;"].join("\n\n") + "\n";

if (process.argv.includes("--check")) {
  if (await readFile(output, "utf8") !== sql) {
    process.exitCode = 1;
    console.error("Supabase bundle is stale. Run node scripts/generate-supabase-bundle.mjs.");
  }
} else {
  await writeFile(output, sql);
}
