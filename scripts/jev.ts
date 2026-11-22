import { readFileSync } from "node:fs";
import { z } from "zod";

const endpoint = "https://api.experientiallabs.ai/v1/systemone";
const instructions = z.string().trim().min(1);
const question = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("choice"),
    instructions,
    criteria: z.record(z.string().min(1), instructions)
      .refine((options) => Object.keys(options).length > 0 && Object.keys(options).length <= 64,
        "Choice requires 1–64 options"),
  }),
  z.strictObject({
    type: z.literal("noul"),
    instructions,
    criteria: z.strictObject({ true: instructions, false: instructions }).optional(),
  }),
  z.strictObject({
    type: z.literal("score"),
    instructions,
    criteria: z.array(instructions).min(2).max(10),
  }),
]);

const requestSchema = z.strictObject({
  model: z.enum(["jev-latest", "jev-latest:free"]).default("jev-latest"),
  state: z.union([z.string(), z.record(z.string(), z.json()), z.array(z.json())]),
  questions: z.record(z.string().min(1), question)
    .refine((questions) => Object.keys(questions).length > 0 && Object.keys(questions).length <= 32,
      "A request requires 1–32 questions"),
});

const responseSchema = z.object({
  answers: z.record(z.string(), z.unknown()),
  usage: z.unknown().optional(),
});

export async function askJev(input: unknown) {
  const key = process.env.EXPERIENTIAL_API_KEY?.trim();
  if (!key) throw new Error("Set EXPERIENTIAL_API_KEY locally before using Jev.");
  const request = requestSchema.parse(input);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(request),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    throw new Error(timeout ? "Jev request timed out." : "Jev gateway transport failed.");
  }

  if (!response.ok) throw new Error(`Jev gateway returned HTTP ${response.status}.`);

  try {
    const result = responseSchema.parse(await response.json());
    const answerIds = Object.keys(request.questions);
    if (answerIds.some((id) => !Object.hasOwn(result.answers, id))) {
      throw new Error("Missing answer");
    }
    return {
      answers: Object.fromEntries(answerIds.map((id) => [id, result.answers[id]])),
      usage: result.usage,
    };
  } catch {
    throw new Error("Jev gateway returned invalid JSON or omitted a requested answer.");
  }
}

if (import.meta.main) {
  try {
    const input: unknown = JSON.parse(readFileSync(0, "utf8"));
    console.log(JSON.stringify(await askJev(input), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Jev request failed.");
    process.exitCode = 1;
  }
}
