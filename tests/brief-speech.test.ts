import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/employees/brief-speech/route";

const { session, rpc, recognize } = vi.hoisted(() => ({
  session: vi.fn(),
  rpc: vi.fn(),
  recognize: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({ getOrganizationContext: session }));
vi.mock("@/lib/supabase/service", () => ({ createSupabaseServiceClient: () => ({ rpc }) }));
const origin = "https://desk.example";
const owner = { activeOrganization: { id: "org" }, user: { id: "owner" }, role: "owner" };
function post(headers: Record<string, string> = {}, bytes = 16000) {
  return POST(
    new Request(origin + "/api/employees/brief-speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        Origin: origin,
        "x-workspace-id": "org",
        ...headers,
      },
      body: new Uint8Array(bytes),
    }),
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BRIEF_TELUGU_ASR_PORT", "8081");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
  vi.stubGlobal("fetch", recognize);
  session.mockResolvedValue(owner);
  rpc.mockResolvedValue({ data: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("accepts only authorized, same-origin manager audio for the active workspace", async () => {
  expect((await post({ Origin: "https://outside.example" })).status).toBe(403);
  expect((await post({ "x-workspace-id": "another" })).status).toBe(403);
  session.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...owner, role: "member" });
  expect((await post()).status).toBe(401);
  expect((await post()).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  expect(recognize).not.toHaveBeenCalled();
});
it("does not send audio when disabled, malformed, over quota or too long", async () => {
  for (const port of ["", "0", "99999", "8081/path", "https://outside.example"]) {
    vi.stubEnv("BRIEF_TELUGU_ASR_PORT", port);
    expect((await post()).status).toBe(404);
  }
  vi.stubEnv("BRIEF_TELUGU_ASR_PORT", "8081");
  expect((await post({ "Content-Type": "text/plain" })).status).toBe(415);
  expect((await post({}, 16001)).status).toBe(400);
  expect((await post({}, 640002)).status).toBe(413);
  rpc.mockResolvedValueOnce({ data: false });
  expect((await post()).status).toBe(429);
  expect(recognize).not.toHaveBeenCalled();
});
it("wraps bounded PCM as a WAV and returns only the editable Telugu text", async () => {
  recognize.mockResolvedValue(Response.json({ text: "  పేరు అడగండి ", private: "omit" }));
  const result = await post();
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(await result.json()).toEqual({ text: "పేరు అడగండి" });
  const [url, options] = recognize.mock.calls[0]!;
  expect(url).toBe("http://127.0.0.1:8081/inference");
  expect(options.redirect).toBe("error");
  const data = Buffer.from(await options.body.get("file").arrayBuffer());
  expect(data.length).toBe(16044);
  expect(data.toString("ascii", 0, 4)).toBe("RIFF");
  expect(data.readUInt32LE(24)).toBe(16000);
  expect(data.readUInt32LE(40)).toBe(16000);
  expect(options.body.get("language")).toBe("te");
});
it("fails closed on unavailable or unusable speech without echoing private responses", async () => {
  for (const response of [
    new Response("private", { status: 500 }),
    Response.json({ text: "" }),
    Response.json({ text: "[BLANK_AUDIO]" }),
    Response.json({ text: "అ".repeat(1300) }),
    new Response("x".repeat(17000)),
  ]) {
    recognize.mockResolvedValueOnce(response);
    const result = await post();
    expect(result.ok).toBe(false);
    expect(await result.text()).toBe("");
  }
});
