import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export const TEST_USERS = {
  alice: "11111111-1111-4111-8111-111111111111",
  bob: "22222222-2222-4222-8222-222222222222",
  carol: "33333333-3333-4333-8333-333333333333",
} as const;

const SUPABASE_STUB = `
  create schema if not exists auth;

  create table auth.users (
    id uuid primary key,
    email text
  );

  -- Mirrors Supabase's auth.uid(): reads the verified JWT claims setting.
  create or replace function auth.uid()
  returns uuid
  language sql
  stable
  as $$
    select nullif(
      current_setting('request.jwt.claims', true)::jsonb ->> 'sub',
      ''
    )::uuid;
  $$;

  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
`;

export async function loadMigrationSql(): Promise<string> {
  const directory = path.join(process.cwd(), "supabase", "migrations");
  const files = (await readdir(directory))
    .filter((file) => file.endsWith(".sql"))
    .sort();

  const statements = await Promise.all(
    files.map((file) => readFile(path.join(directory, file), "utf8")),
  );

  return statements.join("\n\n");
}

export async function createTestDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { vector } });
  await db.exec(SUPABASE_STUB);
  await db.exec(await loadMigrationSql());

  await db.query(
    "insert into auth.users (id, email) values ($1, $2), ($3, $4), ($5, $6)",
    [
      TEST_USERS.alice,
      "alice@example.com",
      TEST_USERS.bob,
      "bob@example.com",
      TEST_USERS.carol,
      "carol@example.com",
    ],
  );

  return db;
}

async function setClaims(db: PGlite, userId: string | null): Promise<void> {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify(userId ? { sub: userId, role: "authenticated" } : {}),
  ]);
}

/**
 * Runs a callback as the `authenticated` role with the given JWT subject.
 * Role and claims are reset afterwards so tests cannot leak identity.
 */
export async function asUser<T>(
  db: PGlite,
  userId: string | null,
  callback: () => Promise<T>,
): Promise<T> {
  await setClaims(db, userId);
  await db.exec("set role authenticated");
  try {
    return await callback();
  } finally {
    await db.exec("reset role");
  }
}

/**
 * Runs as the Supabase service role: bypasses RLS, exactly as the server-side
 * public-chat client does. Tests still assert explicit tenant scoping in code.
 */
export async function asService<T>(
  db: PGlite,
  callback: () => Promise<T>,
): Promise<T> {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claims', $1, false)", ["{}"]);
  await db.exec("set role service_role");
  try {
    return await callback();
  } finally {
    await db.exec("reset role");
  }
}

export async function createOrg(
  db: PGlite,
  name: string,
  slug: string,
): Promise<string> {
  const result = await db.query<{ id: string }>(
    "select public.create_organization($1, $2) as id",
    [name, slug],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("create_organization returned no id");
  return id;
}
