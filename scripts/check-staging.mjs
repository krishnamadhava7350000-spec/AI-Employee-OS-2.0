// Isolated, ephemeral HTTPS staging for the built app. No remote targets or customer data.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseEnv } from "node:util";
import { rehearse } from "./staging-recovery.mjs";

if (
  [".env", ".env.local", ".env.production", ".env.production.local"].some(existsSync) ||
  Object.keys(process.env).some((k) =>
    /^(NEXT_PUBLIC_SUPABASE|SUPABASE_|EXOTEL_|WHATSAPP_|EXPLABS_|_ACCESS_TOKEN)/.test(k),
  )
)
  throw Error("Build and run in a clean workspace without credentials");
assert(existsSync(".next/BUILD_ID"), "Build the app first");
// Pin both clients to the local Docker socket even on hosts with a remote default context.
if (process.platform !== "linux" || !existsSync("/var/run/docker.sock"))
  throw Error("Requires Linux and a local Docker socket");
for (const key of ["DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"])
  delete process.env[key];
process.env.DOCKER_HOST = "unix:///var/run/docker.sock";
const root = await mkdtemp(join(tmpdir(), "aios-stage-"));
const id = "recovery-" + randomUUID().slice(0, 12);
const network = "aios-" + id;
const db = "supabase_db_" + id;
const localUrl = "http://127.0.0.1:57321";
const site = "https://127.0.0.1:4573";
const config = {
  project_id: id,
  api: { port: 57321 },
  db: { port: 57322, shadow_port: 57320, major_version: 17, seed: { enabled: false } },
  auth: { site_url: site, additional_redirect_urls: [site + "/auth/callback", site + "/auth/recovery"] },
  local_smtp: { port: 57324 },
};
function run(name, args, env = process.env) {
  const p = spawnSync(name, args, {
    encoding: "utf8",
    env,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 8388608,
  });
  if (p.status !== 0) {
    // The CLI can include keys, URLs and request payloads in diagnostics.
    throw Error(name + " " + args[0] + " failed with status " + (p.status ?? "unavailable"));
  }
  return p.stdout.trim();
}
const docker = (...args) => run("docker", args);
const supabase = (...args) =>
  run("supabase", [...args, "--workdir", root, "--network-id", network], {
    ...process.env,
    SUPABASE_HOME: root,
  });
const project = join(root, "supabase");
let madeNetwork = false,
  attempted = false;
try {
  await mkdir(project);
  await writeFile(join(project, "config.jsonc"), JSON.stringify(config));
  await cp("supabase/migrations", join(project, "migrations"), { recursive: true });
  docker(
    "network",
    "create",
    "--driver",
    "bridge",
    "--opt",
    "com.docker.network.bridge.host_binding_ipv4=127.0.0.1",
    network,
  );
  madeNetwork = true;
  attempted = true;
  console.log("Starting disposable Supabase", id);
  supabase(
    "start",
    ...(process.env.JOURNEY_PROXY_HEALTH_WORKAROUND === "1" ? ["--ignore-health-check"] : []),
    "--exclude",
    "realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor",
  );
  const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = parseEnv(supabase("status", "-o", "env"));
  assert(API_URL === localUrl && ANON_KEY && SERVICE_ROLE_KEY, "Local database unavailable");
  for (const component of ["db", "kong", "inbucket"]) {
    const ports = JSON.parse(
      docker("inspect", "--format", "{{json .NetworkSettings.Ports}}", "supabase_" + component + "_" + id),
    );
    const bound = Object.values(ports).flat().filter(Boolean);
    assert(
      bound.length && bound.every((b) => b.HostIp === "127.0.0.1"),
      "Non-private binding on " + component,
    );
  }
  console.log("Database, API and test mail restricted to loopback");
  await rehearse({
    root,
    id,
    db,
    docker,
    network,
    site,
    localUrl,
    anon: ANON_KEY,
    service: SERVICE_ROLE_KEY,
  });
} finally {
  try {
    if (attempted) supabase("stop", "--no-backup");
  } finally {
    try {
      if (madeNetwork) docker("network", "rm", network);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
}
