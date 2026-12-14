import { generateKeyPairSync, sign } from "node:crypto";
import { expect, it } from "vitest";
import { checkReceipt } from "../scripts/check-screening";

it("rejects stale, mismatched, denied and unsigned registry evidence without granting dial permission", () => {
  const signer = generateKeyPairSync("ed25519");
  const pin = signer.publicKey.export({ format: "pem", type: "spki" }).toString();
  const scope = {
    tenant: "team-a",
    campaign: "campaign-x",
    recipientDigest: "f".repeat(64),
    issuer: "fixture",
    jurisdiction: "IN",
    attempt: "unique-test-1",
    purpose: "promotion",
  };
  const data = { ...scope, version: 1, checkedAt: 1000, expiresAt: 2000, decision: "clear" };
  function issue(patch: object) {
    const bytes = Buffer.from(JSON.stringify({ ...data, ...patch }));
    return {
      payload: bytes.toString("base64url"),
      signature: sign(null, bytes, signer.privateKey).toString("base64url"),
    };
  }
  const valid = issue({});
  expect(checkReceipt(scope, valid, pin, 1000)).toEqual({ evidence: "matched", dialAuthorized: false });
  for (const patch of [
    { decision: "deny" },
    { tenant: "team-b" },
    { attempt: "replay" },
    { checkedAt: 1500 },
    { expiresAt: 1000 },
    { recipientDigest: "1".repeat(64) },
    { campaign: "campaign-y" },
    { purpose: "other" },
    { phone: "example" },
  ])
    expect(() => checkReceipt(scope, issue(patch), pin, 1000)).toThrow();
  expect(() => checkReceipt(scope, valid, pin, 2000)).toThrow();
  expect(() =>
    checkReceipt(scope, { ...valid, signature: issue({ decision: "deny" }).signature }, pin, 1000),
  ).toThrow();
  expect(() => checkReceipt(scope, valid, "", 1000)).toThrow();
});
