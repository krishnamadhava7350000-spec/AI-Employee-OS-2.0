// Check the register for consistency. Passing this check is not proof that a feature works.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const read = (name) => JSON.parse(readFileSync(new URL("../docs/continuation/" + name + ".json", import.meta.url)));
const ids = (prefix, count, width = 2) => Array.from({ length: count }, (_, i) => prefix + String(i + 1).padStart(width, "0"));
const expected = [...ids("OP-", 48, 3), ...ids("EX-", 24)];
const criteria = read("requirements");
const packages = read("work-packages");
const statuses = ["Implemented and verified", "Implemented but unverified", "Partially implemented",
  "Implemented but defective", "Missing", "Blocked by external dependencies", "Not applicable"];
assert.deepEqual(criteria.map((r) => r.id), expected);
assert.deepEqual(packages.map((p) => p.package), ids("W", 16));
assert.deepEqual(read("findings").map((f) => f.id), ids("A", 41));
assert.deepEqual(read("frontend").map((f) => f.control_id), ids("DES-", 26));
const fingerprint = createHash("sha256").update(JSON.stringify(criteria.map((r) => [r.id, r.acceptance]))).digest("hex");
assert.equal(fingerprint, "16e6f12fc08d834a1bd5fff8317ab09a530a49af5ba497bd17764ec2a4bd5da6", "Original acceptance criteria changed");
for (const r of criteria) {
  assert(statuses.includes(r.state), r.id);
  assert.equal(r.points, Number(r.state === statuses[0]), r.id);
  assert(r.evidence && r.assessment && r.next_action, r.id);
  assert.deepEqual(packages.filter((p) => p.original_requirements.split(/\s+/).includes(r.id)).map((p) => p.package), [r.package]);
}
const score = criteria.reduce((total, row) => total + row.points, 0);
console.log(`Recorded acceptance: ${score}/72 (${(100 * score / 72).toFixed(2)}%). Open: ${72 - score}.`);
for (const state of statuses) console.log(state, criteria.filter((r) => r.state === state).length);
console.log("Register checked. Review the linked tests before relying on any result.");
