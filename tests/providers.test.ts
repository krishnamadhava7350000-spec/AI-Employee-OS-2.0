import { afterEach, describe, expect, it, vi } from "vitest";
import { createExperientialProvider } from "@/lib/providers/experiential";
import { buildPlaygroundKnowledgeQuery } from "@/lib/knowledge/query";
import { createLocalProvider, localEmbedding } from "./helpers/local-provider";
import { AppError } from "@/lib/errors";

function cosine(left: number[], right: number[]): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  return dot / Math.sqrt(leftNorm * rightNorm);
}

describe("local provider", () => {
  it("keeps the product when a customer switches from price to color and brand", async () => {
    const provider = createLocalProvider();
    const messages = [
      { role: "user" as const, content: "Price?" },
      { role: "assistant" as const, content: "Which product would you like the price for?" },
      { role: "user" as const, content: "Car" },
      { role: "assistant" as const, content: "Car price was 200." },
    ];
    const color = { role: "user" as const, content: "What color does it come in?" };
    const ask = (turns: typeof messages, content: string) => provider.generateChat!({
      messages: turns,
      channel: "internal",
      knowledge: [{ content }],
      requestId: "test",
    });

    expect(buildPlaygroundKnowledgeQuery(color.content, [...messages, color]))
      .toBe("What color does it come in? car");
    expect(await ask([...messages, color], "Car price was 200 and bus color is red."))
      .toMatchObject({
        text: "I can’t verify the color for that product right now.",
        knowledgeGap: true,
      });
    expect((await ask([...messages, color], "Car colour is blue and car price was 200.")).text)
      .toBe("Car colour is blue");
    expect((await ask([
      ...messages,
      color,
      { role: "assistant", content: "I don’t have the color for that product." },
      { role: "user", content: "And the brand?" },
    ], "Car brand is Tata and car price was 200.")).text).toBe("Car brand is Tata");
  });

  it("finds an individual price in a dictated note with several prices", async () => {
    const provider = createLocalProvider();
    const ask = (content: string, previousReply?: string) => provider.generateChat!({
      messages: [
        ...(previousReply ? [{ role: "assistant" as const, content: previousReply }] : []),
        { role: "user", content },
      ],
      channel: "internal",
      knowledge: [{ content: "Car price was 200 and bus price was six lakhs, and the van is available on request." }],
      requestId: "test",
    });

    expect((await ask("carprice")).text).toBe("Car price was 200.");
    expect((await ask("car price")).text).toBe("Car price was 200.");
    expect((await ask("What is the bus price?")).text).toBe("Bus price was six lakhs.");
    const clarification = (await ask("price")).text;
    expect(clarification).toBe("Which product would you like the price for?");
    expect((await ask("About the bus", clarification)).text).toBe("Bus price was six lakhs.");
    expect((await ask("Car", clarification)).text).toBe("Car price was 200.");
    expect((await ask("Car", "Bus price was six lakhs.")).text).toBe("Car price was 200.");
    expect((await ask("Van", clarification)).text).toContain("I don’t have a saved price");
  });

  it.each(["internal", "web"] as const)("answers short product questions from a mixed voice note in %s chat", async (channel) => {
    const ask = (content: string) => createLocalProvider().generateChat!({
      messages: [{ role: "user", content }],
      channel,
      knowledge: [{ content: "car price 200rs and best bus price was 6 lacs and what is your option and van price was 5 lakh" }],
      requestId: "test",
    });

    expect((await ask("Car?")).text).toBe("Car price is 200 rupees.");
    expect((await ask("What is the car price?")).text).toBe("Car price is 200 rupees.");
    expect((await ask("Bus?")).text).toBe("Best bus price was 6 lakh.");
    const both = (await ask("What are the car and bus prices?")).text;
    expect(both).toContain("200 rupees");
    expect(both).toContain("6 lakh");
    expect(both).not.toMatch(/van|what is your option/i);
    expect(await ask("Car color?")).toMatchObject({ knowledgeGap: true });
  });

  it("answers from a matching saved fact instead of echoing the playground question", async () => {
    const provider = createLocalProvider();
    const send = (content: string) => provider.generateChat!({
      messages: [{ role: "user", content: "Previous question" }, { role: "user", content }],
      channel: "internal",
      knowledge: [{ content: "Blue saris cost ₹300. Red sarees cost ₹200." }],
      requestId: "test",
    });

    expect((await send("What is the price of a red sari?")).text).toBe(
      "Red sarees cost ₹200.",
    );
    expect((await send("What is the price of a green sari?")).text).toContain("I don’t have a saved price");
    expect((await send("Test interruption")).text).toContain("quiet garden");
  });

  it("responds to a short answer in the context of a preceding greeting", async () => {
    const reply = await createLocalProvider().generateChat!({
      messages: [
        { role: "assistant", content: "Hi, how are you?" },
        { role: "user", content: "Fine, thanks." },
      ],
      requestId: "test",
    });
    expect(reply.text).toBe("Glad to hear it. What can I help you with next?");
    expect(reply.toolCalls).toEqual([]);
  });

  it("produces normalized deterministic vectors", () => {
    const first = localEmbedding("refund policy thirty days");
    const second = localEmbedding("refund policy thirty days");

    expect(first).toHaveLength(1536);
    expect(first).toEqual(second);

    const norm = Math.sqrt(first.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it("scores related text higher than unrelated text", () => {
    const query = localEmbedding("refund policy receipt");
    const related = localEmbedding("refunds are available within 30 days with a receipt");
    const unrelated = localEmbedding("our studio parking is behind the building");

    expect(cosine(query, related)).toBeGreaterThan(cosine(query, unrelated));
  });

  it("only proposes a handoff when that tool is offered", async () => {
    const provider = createLocalProvider();
    const messages = [
      { role: "system" as const, content: "You are an assistant." },
      { role: "user" as const, content: "Please let me speak to a person" },
    ];

    const withoutTools = await provider.generateChat!({
      messages,
      requestId: "test",
    });
    expect(withoutTools.toolCalls).toHaveLength(0);

    const withTools = await provider.generateChat!({
      messages,
      tools: [
        {
          name: "request_human_handoff",
          description: "Hand off",
          parameters: { type: "object" },
        },
      ],
      requestId: "test",
    });
    expect(withTools.toolCalls[0]?.name).toBe("request_human_handoff");
  });
});

describe("Experiential Labs adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const config = {
    apiKey: "xpl_test_key_1234567890",
    baseUrl: "https://api.experientiallabs.ai/v1",
    model: "deepseek-v4.1-flash",
    embeddingModel: "text-embedding-3-small",
    dimensions: 1536,
  };

  it.each([
    "claude-haiku-5.5",
    "deepseek-v4.1-flash",
    "deepseek-v4.1-flash-1017",
    "deepseek-v4-flash",
    "gpt-6-luna",
    "qwen3.8-27b",
  ])("routes %s and maps tool calls and usage", async (model) => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          model,
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: {
                      name: "request_human_handoff",
                      arguments: '{"reason":"Customer asked"}',
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 42, completion_tokens: 7 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = createExperientialProvider({
      ...config,
      model,
      baseUrl: "https://alternate.example/v1",
    });
    const result = await provider.generateChat!({
      messages: [{ role: "user", content: "A person please" }],
      requestId: "req-1",
    });

    expect(result.toolCalls[0]).toMatchObject({
      id: "call_1",
      name: "request_human_handoff",
    });
    expect(result.usage).toEqual({ inputTokens: 42, outputTokens: 7 });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.experientiallabs.ai/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining(JSON.stringify({ model }).slice(1, -1)),
        headers: expect.objectContaining({
          authorization: `Bearer ${config.apiKey}`,
        }),
      }),
    );
  });

  it("validates embedding dimensions", async () => {
    const vector = new Array(1536).fill(0);
    vector[0] = 1;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            model: "text-embedding-3-small",
            data: [{ index: 0, embedding: vector }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    const provider = createExperientialProvider(config);
    const result = await provider.embed!({
      texts: ["hello"],
      requestId: "req-2",
    });
    expect(result.vectors[0]).toHaveLength(1536);
  });

  it("matches reordered embeddings to their source text and rejects malformed batches", async () => {
    const first = Array(1536).fill(0);
    const second = Array(1536).fill(1);
    const data = [{ index: 1, embedding: second }, { index: 0, embedding: first }];
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data })));
    const provider = createExperientialProvider(config);
    const embed = () => provider.embed!({ texts: ["first", "second"], requestId: "batch" });

    expect((await embed()).vectors).toEqual([first, second]);
    data[0]!.index = 0;
    await expect(embed()).rejects.toMatchObject({ code: "provider_unavailable" });
    data[0]!.index = 1;
    second[0] = null;
    await expect(embed()).rejects.toMatchObject({ code: "provider_unavailable" });
  });

  it("maps rate limits to a safe provider error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response("rate limited", {
          status: 429,
          headers: { "content-type": "text/plain" },
        }),
      ),
    );

    const provider = createExperientialProvider(config);
    const error = await provider
      .generateChat!({
        messages: [{ role: "user", content: "hello" }],
        requestId: "req-3",
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "provider_unavailable", status: 503 });
  });
});
