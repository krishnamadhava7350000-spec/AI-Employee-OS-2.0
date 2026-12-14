// Offline review of a proposed evidence exchange. No network, dispatch or authorization.
import { createPublicKey, verify } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/);
const context = z.strictObject({
  tenant: id,
  campaign: id,
  attempt: id,
  issuer: id,
  jurisdiction: id,
  purpose: id,
  recipientDigest: z.string().regex(/^[0-9a-f]{64}$/),
});
const envelope = z.strictObject({
  payload: z.string().regex(/^[a-zA-Z0-9_-]{1,4096}$/),
  signature: z.string().regex(/^[a-zA-Z0-9_-]{86}$/),
});
const receipt = context.extend({
  version: z.literal(1),
  decision: z.literal("clear"),
  checkedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
});
export function checkReceipt(expected: unknown, input: unknown, trustedPem: string, now = Date.now()) {
  const scope = context.parse(expected);
  const proof = envelope.parse(input);
  const key = createPublicKey(trustedPem);
  const bytes = Buffer.from(proof.payload, "base64url");
  const sig = Buffer.from(proof.signature, "base64url");
  if (
    !trustedPem.startsWith("-----BEGIN PUBLIC KEY-----") ||
    key.asymmetricKeyType !== "ed25519" ||
    bytes.toString("base64url") !== proof.payload ||
    sig.toString("base64url") !== proof.signature ||
    !verify(null, bytes, key, sig)
  )
    throw Error("Invalid signature");
  const result = receipt.parse(JSON.parse(bytes.toString("utf8")));
  if (
    !Number.isSafeInteger(now) ||
    now < result.checkedAt ||
    now >= result.expiresAt ||
    Object.keys(scope).some((k) => result[k as keyof typeof scope] !== scope[k as keyof typeof scope])
  )
    throw Error("Screening evidence does not match the requested operation");
  return { evidence: "matched", dialAuthorized: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const read = (file: string) => {
      const stat = statSync(file);
      if (!stat.isFile() || stat.size > 8192) throw Error("Invalid fixture");
      return readFileSync(file, "utf8");
    };
    if (process.argv.length !== 5) throw Error("Missing files");
    console.log(
      JSON.stringify(
        checkReceipt(
          JSON.parse(read(process.argv[2]!)),
          JSON.parse(read(process.argv[3]!)),
          read(process.argv[4]!),
        ),
      ),
    );
  } catch {
    console.error("Evidence unavailable, invalid or expired. Keep dispatch disabled.");
    process.exitCode = 1;
  }
}
