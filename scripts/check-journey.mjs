// Runs against an isolated Supabase CLI project, never the developer's linked database.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

// Next loads dotenv files even when started with a minimal environment.
// Use a separate checkout and a clean build for this disposable test.
if ([".env", ".env.local", ".env.production", ".env.production.local"].some(existsSync)
    || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  throw new Error("Run check:journey from a clean build without Supabase settings or dotenv files.");
}

// Optional synthetic Telugu audio, kept outside the checkout. Never inherit a
// live service setting into a local journey.
const fixture = process.env.JOURNEY_TELUGU_WAV;
const port = process.env.JOURNEY_TELUGU_PORT;
if (fixture || port) {
  if (!fixture?.endsWith(".wav") || !existsSync(fixture) || !port || !/^[1-9]\d{3,4}$/.test(port)
      || Number(port) < 1024 || Number(port) > 65535) {
    throw new Error("Supply a local synthetic WAV and a valid loopback recognizer port together.");
  }
}
const directory = await mkdtemp(join(tmpdir(), "employee-journey-"));
const project = join(directory, "supabase");
const localUrl = "http://127.0.0.1:56321";
const site = "http://127.0.0.1:4173";
const config = {
  project_id: "journey-" + randomUUID().slice(0, 18),
  api: { port: 56321 },
  db: { port: 56322, shadow_port: 56320, major_version: 17, seed: { enabled: false } },
  auth: { site_url: site, additional_redirect_urls: [site + "/auth/callback", site + "/auth/recovery"] },
  local_smtp: { port: 56324 },
};

function supabase(...args) {
  // Supabase prints local credentials on stdout at startup. Keep stdout private.
  const result = spawnSync("supabase", [...args, "--workdir", directory], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, SUPABASE_HOME: directory },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Local Supabase " + args[0] + " failed");
  return result.stdout;
}

await mkdir(project);
await writeFile(join(project, "config.jsonc"), JSON.stringify(config));
await cp("supabase/migrations", join(project, "migrations"), { recursive: true });
try {
  // Some cloud hosts proxy container health probes. The browser suite checks
  // actual Auth, PostgREST and application readiness before creating fixtures.
  const proxyWorkaround = process.env.JOURNEY_PROXY_HEALTH_WORKAROUND === "1"
    ? ["--ignore-health-check"] : [];
  supabase("start", ...proxyWorkaround, "--exclude", "realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor");
  const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = parseEnv(supabase("status", "-o", "env"));
  if (API_URL !== localUrl || !ANON_KEY || !SERVICE_ROLE_KEY) throw new Error("Missing local test stack");

  const tests = spawnSync(process.execPath, ["node_modules/@playwright/test/cli.js", "test"], {
    stdio: "inherit",
    env: {
      PATH: process.env.PATH,
      CI: process.env.CI,
      PLAYWRIGHT_CHROMIUM_EXECUTABLE: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
      PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
      NEXT_TELEMETRY_DISABLED: "1",
      TEST_CUSTOMER_JOURNEY: "1",
      ...(fixture && port ? { JOURNEY_TELUGU_WAV: fixture, BRIEF_TELUGU_ASR_PORT: port } : {}),
      NEXT_PUBLIC_SUPABASE_URL: localUrl,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY,
      NEXT_PUBLIC_SITE_URL: site,
      CHAT_IP_SALT: randomUUID(),
      EXPLABS_MODEL: "test-chat",
      EXPLABS_EMBEDDING_MODEL: "test-embeddings",
      EXPLABS_BASE_URL: "http://127.0.0.1:4191/v1",
      EXPLABS_API_KEY: "synthetic-provider",
    },
  });
  if (tests.error) throw tests.error;
  process.exitCode = tests.status ?? 1;
} finally {
  supabase("stop", "--no-backup");
  await rm(directory, { recursive: true, force: true });
}
