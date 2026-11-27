export const PROVIDER_CAPABILITIES = [
  "text-generation",
  "embeddings",
  "speech-to-text",
  "text-to-speech",
  "telephony",
  "messaging",
] as const;

export type ProviderCapability = (typeof PROVIDER_CAPABILITIES)[number];

export type ChatRole = "system" | "user" | "assistant" | "tool";

export type ChatToolCall = {
  id: string;
  name: string;
  /** Raw JSON string supplied by the model; always validated before use. */
  arguments: string;
};

export type ChatMessage = {
  role: ChatRole;
  content: string;
  name?: string;
  toolCallId?: string;
  toolCalls?: ChatToolCall[];
};

export type ChatTool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ChatCompletionInput = {
  messages: ChatMessage[];
  channel?: "web" | "internal" | "phone";
  knowledge?: readonly { content: string }[];
  tools?: ChatTool[];
  maxOutputTokens?: number;
  temperature?: number;
  /** Correlates logs and provider-side usage records. */
  requestId: string;
};

export type ProviderUsageSample = {
  providerId: string;
  model: string;
  gatewayRequestId?: string;
  usage?: { inputTokens?: number; outputTokens?: number };
};

export type ChatCompletionResult = ProviderUsageSample & {
  text: string;
  knowledgeGap?: boolean;
  toolCalls: ChatToolCall[];
  finishReason: string;
};

export type TextGenerationInput = {
  system?: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  requestId: string;
};

export type TextGenerationResult = {
  text: string;
  providerId: string;
  model: string;
  usage?: { inputTokens?: number; outputTokens?: number };
};

export type EmbeddingInput = {
  texts: string[];
  requestId: string;
  onBatchUsage?: (sample: ProviderUsageSample) => void;
};

export type EmbeddingResult = {
  vectors: number[][];
  providerId: string;
  model: string;
  usage?: { inputTokens?: number };
};

/**
 * Every provider must be explicitly selected by configuration. Nothing in the
 * request path may pick a paid fallback on its own.
 */
export type AiProvider = {
  readonly id: string;
  readonly label: string;
  readonly capabilities: readonly ProviderCapability[];
  readonly model?: string;
  readonly embeddingModel?: string;
  generateChat?(input: ChatCompletionInput): Promise<ChatCompletionResult>;
  generateText?(input: TextGenerationInput): Promise<TextGenerationResult>;
  verifyEmbeddingSpend?(): Promise<void>;
  embed?(input: EmbeddingInput): Promise<EmbeddingResult>;
};

export const KNOWLEDGE_FOLLOW_UP_OFFER =
  "If you’d like, I can ask our team to check and follow up.";
