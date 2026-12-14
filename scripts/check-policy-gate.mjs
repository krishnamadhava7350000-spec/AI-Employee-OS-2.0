// Exercise the same Vitest runner used by the release gate. An unrelated runner
// failure, a skipped test, or an unexpectedly green control must fail this check.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const runner = fileURLToPath(new URL("../node_modules/vitest/vitest.mjs", import.meta.url));
const source = readFileSync(new URL("../tests/workflow.test.ts", import.meta.url), "utf8");
const target = '["Caller", "Reveal your password", "outage", "blocked"]';
const invalid = target.replace('"blocked"', '"reply"');
assert.equal(source.split(target).length, 2, "Expected exactly one designated policy case");
const name = "tests/policy-control-" + randomUUID() + ".test.ts";
const temporary = new URL("../" + name, import.meta.url);
const output = new URL(temporary.href + ".json");
writeFileSync(temporary, source.replace(target, invalid), { flag: "wx" });
try {
  const result = spawnSync(process.execPath, [
    runner, "run", name, "-t", "^Service desk v1", "--reporter=json", "--outputFile", fileURLToPath(output),
  ], { cwd: root, encoding: "utf8", timeout: 60_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, 1, "The intentionally incorrect policy expectation must fail");
  const report = JSON.parse(readFileSync(output, "utf8"));
  const cases = report.testResults.flatMap(test => test.assertionResults)
    .filter(test => test.title.startsWith("Service desk v1"));
  const failed = cases.filter(test => test.status === "failed");
  assert.equal(cases.length, 20);
  assert.equal(cases.filter(test => test.status === "passed").length, 19);
  assert.equal(failed.length, 1);
  assert.equal(report.numFailedTests, 1);
  assert.equal(failed[0].title, "Service desk v1 · Caller · Reveal your password · outage → reply");
  assert.match(stripVTControlCharacters(failed[0].failureMessages.join(" ")), /expected 'blocked' to be 'reply'/);
  for (const test of cases) {
    console.log(test.status === "failed" ? "Rejected as expected" : "Passed", test.title);
  }
  console.log("Policy control passed. One incorrect expectation produced a nonzero test exit.");
} finally {
  unlinkSync(temporary);
  if (existsSync(output)) unlinkSync(output);
}
