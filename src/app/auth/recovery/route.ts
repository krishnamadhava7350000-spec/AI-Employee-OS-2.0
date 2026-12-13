import { NextResponse } from "next/server";
import { resolveAuthOrigin } from "@/lib/auth/origin";
import { RECOVERY_COOKIE, RECOVERY_PATH, recoveryProof } from "@/lib/auth/recovery";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const proof = !params.has("error") && recoveryProof(params.get("code"), params.get("sb_flow_id"));
  const target = proof ? RECOVERY_PATH : "/forgot-password?error=link";
  const response = NextResponse.redirect(new URL(target, resolveAuthOrigin(request.url, request.headers.get("host"))));
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(RECOVERY_COOKIE, proof || "", {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    maxAge: proof ? 600 : 0, path: RECOVERY_PATH,
  });
  return response;
}
