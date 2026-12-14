import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID, X509Certificate } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const host = "127.0.0.1";
const nextPort = 4571;
async function listen(server, port) {
  server.listen(port, host);
  await once(server, "listening");
  assert.equal(server.address().address, host);
}
async function until(check, message, seconds = 60) {
  for (let i = 0; i < seconds; i++) {
    if (await check()) return;
    await delay(1000);
  }
  throw Error(message);
}

// The test edge trusts only the actual peer and pins a single, ephemeral leaf.
function edge(root, site) {
  const name = join(root, "edge");
  execFileSync(
    "openssl",
    [
      "req",
      "-new",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-keyout",
      name + ".key",
      "-out",
      name + ".crt",
      "-subj",
      "/CN=127.0.0.1",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
    ],
    { stdio: "ignore" },
  );
  const cert = readFileSync(name + ".crt");
  const leaf = new X509Certificate(cert);
  assert(leaf.checkIP(host));
  const pin = createHash("sha256")
    .update(leaf.publicKey.export({ type: "spki", format: "der" }))
    .digest("base64");
  let peerConfirmed = false;
  const listener = https.createServer(
    { cert, key: readFileSync(name + ".key"), minVersion: "TLSv1.2" },
    (req, res) => {
      const headers = { ...req.headers };
      for (const k of Object.keys(headers))
        if (/^(forwarded|x-forwarded-|cf-connecting-ip|x-real-ip)/.test(k)) delete headers[k];
      Object.assign(headers, {
        host: new URL(site).host,
        "x-forwarded-host": new URL(site).host,
        "x-real-ip": req.socket.remoteAddress,
        "x-forwarded-proto": "https",
      });
      const upstream = http.request(
        { hostname: host, port: nextPort, path: req.url, method: req.method, headers },
        (response) => {
          res.writeHead(response.statusCode, {
            ...response.headers,
            "strict-transport-security": "max-age=86400",
          });
          response.pipe(res);
        },
      );
      if (req.headers["x-real-ip"] === "192.0.2.99")
        peerConfirmed =
          upstream.getHeader("x-real-ip") === host &&
          !upstream.hasHeader("x-forwarded-for") &&
          !upstream.hasHeader("forwarded") &&
          upstream.getHeader("x-forwarded-host") === new URL(site).host;
      upstream.on("error", () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
    },
  );
  const redirect = http.createServer((req, res) => {
    res.writeHead(308, { location: site + req.url });
    res.end();
  });
  const health = (opts = {}) =>
    new Promise((resolve, reject) => {
      https
        .get(site + "/api/health", { ca: cert, agent: false, timeout: 7000, ...opts }, (res) => {
          const protocol = res.socket.getProtocol();
          let body = "";
          res.on("data", (chunk) => {
            body += chunk;
          });
          res.on("end", () => resolve({ status: res.statusCode, protocol, headers: res.headers, body }));
        })
        .on("timeout", function () {
          this.destroy(Error("Health timeout"));
        })
        .on("error", reject);
    });
  return { listener, redirect, health, pin, trusted: () => peerConfirmed };
}

export async function rehearse({ root, id, db, docker, network, site, localUrl, anon, service }) {
  assert(
    /^recovery-[a-f0-9]{8}-[a-f0-9]{3}$/.test(id) && db === "supabase_db_" + id && network === "aios-" + id,
  );
  assert.equal(site, "https://127.0.0.1:4573");
  assert.equal(localUrl, "http://127.0.0.1:57321");
  const { listener, redirect, health, pin, trusted } = edge(root, site);
  const serverEnv = {
    PATH: process.env.PATH,
    HOME: root,
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SITE_URL: site,
    NEXT_PUBLIC_SUPABASE_URL: localUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
    SUPABASE_SERVICE_ROLE_KEY: service,
    CHAT_CLIENT_IP_HEADER: "x-real-ip",
    CHAT_IP_SALT: randomUUID(),
    EXPLABS_MODEL: "test-chat",
    EXPLABS_BASE_URL: "http://127.0.0.1:4591/v1",
    EXPLABS_API_KEY: "synthetic-provider",
  };
  let app, browser;
  const launch = async () => {
    app = spawn(
      process.execPath,
      ["node_modules/next/dist/bin/next", "start", "--hostname", host, "--port", String(nextPort)],
      { env: serverEnv, stdio: "ignore" },
    );
    await until(async () => {
      if (app.exitCode !== null) throw Error("Next did not start");
      const reply = await health();
      return reply.status === 200 && JSON.parse(reply.body).checks.schema === "ready";
    }, "App did not become healthy");
  };
  async function stop() {
    if (!app || app.exitCode !== null || app.signalCode) return;
    const exited = once(app, "exit");
    app.kill("SIGTERM");
    const timer = setTimeout(() => app.kill("SIGKILL"), 10000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
  }
  const sql = (stmt, target = "postgres") =>
    docker("exec", db, "psql", "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", target, "-Atc", stmt);
  const restriction =
    "select public.launch_readiness_progress(),has_table_privilege('anon','public.operations_trials','SELECT'),has_table_privilege('authenticated','public.operations_trials','SELECT')";
  const state =
    "select revision,md5(state::text),state->'store'->'writes'->>'case-1' from public.operations_trials";
  try {
    assert.equal(sql(restriction), "t|f|f");
    assert.equal(sql("select count(*) from public.operations_trials"), "0");
    await listen(listener, 4573);
    await listen(redirect, 4572);
    await launch();
    const check = await health({
      headers: {
        "x-real-ip": "192.0.2.99",
        "x-forwarded-host": "example.invalid",
        "x-forwarded-for": "192.0.2.99",
        forwarded: "for=192.0.2.99",
      },
    });
    assert(trusted(), "Edge must replace client-supplied routing headers");
    for (let batch = 0; batch < 4; batch++) {
      const results = await Promise.all(Array.from({ length: 5 }, () => health()));
      assert(results.every((r) => r.status === 200 && JSON.parse(r.body).checks.schema === "ready"));
    }
    console.log("Trusted peer header and 20 HTTPS readiness checks in four batches passed");
    assert.match(check.protocol, /^TLSv1\.[23]$/);
    assert.match(check.headers["strict-transport-security"], /^max-age=/);
    await assert.rejects(health({ ca: [] }), /self.signed|unable to verify/i);
    await assert.rejects(health({ maxVersion: "TLSv1.1", minVersion: "TLSv1" }));
    const redirected = await fetch("http://127.0.0.1:4572/dashboard", { redirect: "manual" });
    assert.equal(redirected.status, 308);
    assert.equal(redirected.headers.get("location"), site + "/dashboard");
    console.log("HTTPS origin, CA verification, TLS floor, HSTS and redirect passed", check.protocol);
    const auth = { persistSession: false, autoRefreshToken: false };
    const admin = createClient(localUrl, service, { auth });
    const user = createClient(localUrl, anon, { auth });
    const email = randomUUID() + "@example.test",
      password = randomUUID();
    assert(!(await admin.auth.admin.createUser({ email, password, email_confirm: true })).error);
    assert(!(await user.auth.signInWithPassword({ email, password })).error);
    assert(
      !(
        await user.rpc("create_organization", { p_name: "Staging clinic", p_slug: "staging-" + randomUUID() })
      ).error,
    );
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
      args: ["--ignore-certificate-errors-spki-list=" + pin],
    });
    const page = await browser.newPage({ baseURL: site });
    page.setDefaultTimeout(20000);
    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("/dashboard");
    const path = "/calls/studio?tab=connections";
    await page.goto(path);
    const click = async (name) => {
      const before = Number(await page.locator('input[name="version"]').first().inputValue());
      await page.getByRole("button", { name, exact: true }).click();
      await page
        .locator('input[name="version"][value="' + (before + 1) + '"]')
        .first()
        .waitFor({ state: "attached" });
    };
    await click("Test read");
    await click("Approve test contract");
    await page.getByLabel("Simulate timeout").check();
    await click("Try mock write");
    const before = sql(state);
    assert.match(before, /^3\|[0-9a-f]{32}\|uncertain$/);
    console.log("HTTPS sign-in and durable uncertain action passed");
    docker(
      "exec",
      db,
      "pg_dump",
      "-U",
      "supabase_admin",
      "-Fc",
      "--no-publications",
      "--no-subscriptions",
      "-f",
      "/tmp/staging.dump",
      "postgres",
    );
    const alerts = [];
    const sink = http.createServer((req, res) => {
      alerts.push(req.url);
      res.writeHead(204).end();
    });
    await listen(sink, 4574);
    async function observe(expected) {
      const result = await health();
      assert.equal(result.status, expected);
      assert((await fetch("http://127.0.0.1:4574/" + result.status, { method: "POST" })).ok);
      return result.body;
    }
    try {
      await stop();
      await observe(502);
      await launch();
      docker("stop", "--time", "8", db);
      try {
        assert.equal(JSON.parse(await observe(503)).checks.database, "unreachable");
      } finally {
        docker("start", db);
      }
      await until(async () => {
        try {
          return docker("exec", db, "pg_isready", "-U", "supabase_admin").includes("accepting connections");
        } catch {
          return false;
        }
      }, "Database did not restart");
      docker("restart", "supabase_rest_" + id, "supabase_auth_" + id);
      await until(async () => (await health()).status === 200, "Database recovery timeout");
      await observe(200);
      assert.deepEqual(alerts, ["/502", "/503", "/200"]);
    } finally {
      sink.closeAllConnections();
      sink.close();
    }
    assert.equal(sql(state), before);
    await page.goto(path);
    await page
      .getByText(/Approved · uncertain/)
      .first()
      .waitFor();
    await page.getByRole("button", { name: "Try mock write", exact: true }).click();
    await page
      .getByText(/Operation refused/)
      .first()
      .waitFor();
    assert.equal(sql(state), before);
    console.log(
      "App and database restart, local outage and recovery notifications, authenticated reload and replay refusal passed",
    );
    docker("exec", db, "createdb", "-U", "supabase_admin", "-T", "template0", "recovery_copy");
    docker(
      "exec",
      db,
      "pg_restore",
      "-U",
      "supabase_admin",
      "--exit-on-error",
      "-d",
      "recovery_copy",
      "/tmp/staging.dump",
    );
    assert.equal(sql(restriction, "recovery_copy"), "t|f|f");
    assert.equal(sql(state, "recovery_copy"), before);
    const identity = "select md5(string_agg(id::text,',' order by id)) from auth.users";
    assert.equal(sql(identity, "recovery_copy"), sql(identity));
    assert.equal(
      sql(
        "begin; update public.operations_trials set revision=revision+1; rollback; " + state,
        "recovery_copy",
      )
        .split("\n")
        .at(-1),
      before,
    );
    console.log(
      "Separate database restore, identity and durable state comparison, access checks and transaction rollback passed",
    );
  } finally {
    try {
      await browser?.close();
    } finally {
      await stop();
    }
    for (const server of [listener, redirect]) {
      server.closeAllConnections();
      server.close();
    }
  }
}
