import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

export function hasPhoneAuthorization(request: Request, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(expected));
}

export { readBoundedJson as readPhoneBody } from "@/lib/api/json-body";
