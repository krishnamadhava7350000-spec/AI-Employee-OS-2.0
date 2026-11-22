import { afterEach, expect, it, vi } from "vitest";
import { askJev } from "../scripts/jev";

const input = {
  model: "jev-latest:free",
  state: { diff: "Tightens validation", tests: "Unit checks passed" },
  questions: {
    review: {
      type: "choice",
      instructions: "Does the diff need review?",
      criteria: { accept: "Low risk", review: "Needs inspection" },
    },
    tested: { type: "noul", instructions: "The change has a unit test." },
    risk: { type: "score", instructions: "Assess risk", criteria: ["Low", "High"] },
  },
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("posts native questions and returns answers by ID with reported usage", async () => {
  vi.stubEnv("EXPERIENTIAL_API_KEY", "mock-key");
  const payload = { answers: { review: "review", tested: true, risk: 1 }, usage: { input_tokens: 95 } };
  const fetchMock = vi.fn().mockResolvedValue(Response.json(payload));
  vi.stubGlobal("fetch", fetchMock);

  await expect(askJev(input)).resolves.toEqual(payload);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    "https://api.experientiallabs.ai/v1/systemone",
    {
      method: "POST",
      headers: { authorization: "Bearer mock-key", "content-type": "application/json" },
      body: JSON.stringify(input),
      redirect: "error",
      signal: expect.any(AbortSignal),
    },
  );
});

it("requires the local key and rejects oversized question maps before sending", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("EXPERIENTIAL_API_KEY", "");
  await expect(askJev(input)).rejects.toThrow("Set EXPERIENTIAL_API_KEY locally");

  vi.stubEnv("EXPERIENTIAL_API_KEY", "mock-key");
  const questions = Object.fromEntries(
    Array.from({ length: 33 }, (_, index) => [`q${index}`, input.questions.tested]),
  );
  await expect(askJev({ ...input, questions })).rejects.toThrow("1–32");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("reports an HTTP failure after one attempt", async () => {
  vi.stubEnv("EXPERIENTIAL_API_KEY", "mock-key");
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);

  await expect(askJev(input)).rejects.toThrow("HTTP 503");
  expect(fetchMock).toHaveBeenCalledOnce();
});
