import "server-only";

import { callRehearsalOpening, CALLBACK_REHEARSAL_INSTRUCTIONS, CALL_REHEARSAL_INSTRUCTIONS, outboundPermission } from "./call-rehearsal";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError, isAppError, ToolOutcomeUnknownError } from "@/lib/errors";
import { embedQuery } from "@/lib/knowledge/embed";
import { recordAuditEvent } from "@/lib/data/audit";
import { recordProviderUsage } from "@/lib/data/provider-usage";
import {
  searchEmployeeKnowledgeService,
  searchPublicEmployeeKnowledge,
  type KnowledgeMatch,
} from "@/lib/data/knowledge";
import { logger } from "@/lib/logging/logger";
import { getAiProvider } from "@/lib/providers";
import { buildPlaygroundKnowledgeQuery } from "@/lib/knowledge/query";
import { KNOWLEDGE_FOLLOW_UP_OFFER, type ChatCompletionResult, type ChatMessage } from "@/lib/providers/types";
import { guardAssistantOutput } from "@/lib/security/output";
import { SAFE_INJECTION_REPLY, screenInput } from "@/lib/security/screen";
import { googleCalendarSettings } from "@/lib/calendar/google";
import { buildConversationMessages, buildSystemPrompt } from "./prompt";
import {
  claimAction,
  completeAction,
  confirmAndClaimAction,
  failAction,
  getActionForConversation,
  insertAction,
  insertMessage,
  listRecentMessages,
  markActionUncertain,
  touchConversation,
  type ActionRecord,
  type ConversationRecord,
} from "./repository";
import {
  getToolDefinition,
  listToolsForEmployee,
  type ToolDefinition,
} from "./tools";
import type {
  BrainActionView,
  BrainActor,
  BrainInput,
  BrainReply,
  ConfirmActionInput,
} from "./types";

const CONFIRMATION_TTL_MS = 10 * 60 * 1000;

const SAFE_PROVIDER_FAILURE =
  "I'm having trouble reaching the assistant service right now. No action was taken. Please try again, or ask to speak with a teammate.";

const SAFE_TOOL_DENIED =
  "I can't do that from this chat. I can pass your request to a teammate instead.";

const SAFE_INVALID_TOOL_ARGS =
  "I need a little more detail before I can do that. Could you rephrase your request?";

const SAFE_TOOL_FAILURE =
  "That request didn't go through, and I don't have a confirmed result. No retry was attempted.";

const SAFE_UNCERTAIN =
  "I couldn't verify whether that request completed, so I won't retry it automatically. A teammate will need to check and follow up.";

const SAFE_ACTION_CONFLICT =
  "That confirmation has already been used or has expired. Please ask again if you still want it.";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function uniqueTitles(matches: KnowledgeMatch[]): string[] {
  return [...new Set(matches.map((match) => match.documentTitle))].slice(0, 4);
}

function actionView(
  id: string,
  status: BrainActionView["status"],
  summary: string,
  extra: { token?: string; reference?: string } = {},
): BrainActionView {
  return { id, status, summary, ...extra };
}

export async function runBrain(input: BrainInput): Promise<BrainReply> {
  const {
    service,
    employee,
    organizationName,
    conversation,
    channel,
    actor,
  } = input;

  const callDirection = channel === "phone" ? (input.callDirection ?? "inbound") : channel === "internal" ? input.callDirection : undefined;
  const requestedCallback = callDirection === "outbound" && (channel === "phone" || input.requestedCallback === true);
  const requestId = randomUUID();
  const userText = input.userText.trim().slice(0, channel === "web" ? 2000 : 4000);
  const screen = screenInput(userText);

  const userMessage = await insertMessage(service, {
    organizationId: employee.organizationId,
    conversationId: conversation.id,
    role: "user",
    content: userText,
    metadata: { channel, risk: screen.risk, ...(callDirection && { callDirection }), ...(requestedCallback && { requestedCallback }) },
  });

  const audit = async (
    action: string,
    metadata: Record<string, unknown> = {},
  ) =>
    recordAuditEvent(service, {
      organizationId: employee.organizationId,
      actorType: actor.type,
      actorId: actor.id,
      action,
      targetType: "conversation",
      targetId: conversation.id,
      metadata: { channel, ...metadata },
    });

  let outboundAccepted = false;
  const persist = async (
    text: string,
    citations: BrainReply["citations"],
    metadata: Record<string, unknown> = {},
    status?: ConversationRecord["status"],
  ) => {
    await insertMessage(service, {
      organizationId: employee.organizationId,
      conversationId: conversation.id,
      role: "assistant",
      content: text,
      citations,
      metadata,
    });
    await touchConversation(
      service,
      conversation.id,
      employee.organizationId,
      status,
    );
  };

  if (screen.blocked) {
    await persist(SAFE_INJECTION_REPLY, [], { blocked: true });
    await audit("chat.injection_blocked", { reasons: screen.reasons });
    return { text: SAFE_INJECTION_REPLY, citations: [], blocked: true };
  }

  const history = await listRecentMessages(service, conversation.id, 18);
  const lastAssistant = history.findLast((message) => message.role === "assistant");
  const lastMetadata = lastAssistant?.metadata;
  let firstOutboundAcceptance = false;
  if (callDirection === "outbound") {
    const response = outboundPermission(userText);
    const telugu = /[\u0c00-\u0c7f]/u.test(userText);
    const ended = conversation.status === "closed" || lastMetadata?.outboundEnded === true;
    outboundAccepted = lastMetadata?.outboundAccepted === true;
    if (ended || response === "declined") {
      const text = ended
        ? (telugu ? "ఈ కాల్ ముగిసింది." : "This call has ended.")
        : (telugu ? "సరే. మీ సమయానికి ధన్యవాదాలు." : "Of course. Thank you for your time.");
      await persist(text, [], { outboundEnded: true }, "closed");
      await audit("chat.replied", { citationCount: 0, outboundEnded: true });
      return { text, citations: [], ...(channel === "phone" && { endCall: true }) };
    }
    if (!outboundAccepted && response !== "accepted") {
      const text = telugu ? "ఇప్పుడు మాట్లాడవచ్చా?" : "Is now a good time to talk?";
      await persist(text, []);
      await audit("chat.replied", { citationCount: 0 });
      return { text, citations: [] };
    }
    firstOutboundAcceptance = !outboundAccepted;
    outboundAccepted = true;
  }

  const isOpeningGreeting = !callDirection && history.length === 1 &&
    /^(?:(?:oh|um|uh)[,\s]+)?(?:hi|hey|hello)(?: there)?[.!?\s]*$/i.test(userText);
  const followsRecordedHandoff =
    lastMetadata?.toolName === "request_human_handoff" &&
    (lastMetadata.verified === true || lastMetadata.handoffAcknowledgement === true);
  const recordedHandoff = history.findLast(
    ({ role, metadata }) => role === "assistant" &&
      metadata.toolName === "request_human_handoff" && metadata.verified === true,
  );
  const asksFollowUpStatus =
    /\b(?:when|how (?:soon|long)|status|(?:any|an|the) update|(?:has|have) .* responded|still waiting|response time|time\s?frame|eta)\b/i.test(userText) &&
    /\b(?:contact|call|reply|respond|follow[ -]?up|hear back|team(?:mate)?|request|reference|waiting)\b/i.test(userText);
  const isAcknowledgement =
    followsRecordedHandoff &&
    /^(?:ok(?:ay)?|thanks?|thank you|got it|alright)(?:[,\s]+(?:thanks|thank you))?[.!\s]*$/iu.test(userText);
  const hasRecordedHandoff = conversation.status === "handoff" || Boolean(recordedHandoff);
  const isStatusQuestion = asksFollowUpStatus && hasRecordedHandoff;
  const isContactQuestion = hasRecordedHandoff &&
    /\b(?:contact (?:number|details|information|info)|phone(?: number)?|telephone|email(?: address)?|number (?:to|can I) (?:call|dial)|how (?:can|do) I (?:reach|contact|call|email))\b/i.test(userText);

  if (isAcknowledgement || isStatusQuestion) {
    const reference = recordedHandoff?.metadata.reference;
    const referenceText = typeof reference === "string" && /^[0-9a-f]{8}$/i.test(reference)
      ? ` Your reference is ${reference}.`
      : "";
    const text = isStatusQuestion
      ? `Your follow-up request is already recorded.${referenceText} I don’t have a confirmed response time from the team yet.`
      : "You’re welcome. Your follow-up request is already recorded.";
    await persist(text, [], {
      toolName: "request_human_handoff",
      handoffAcknowledgement: true,
    });
    await audit("chat.replied", { citationCount: 0, handoffAcknowledgement: true });
    return { text, citations: [] };
  }

  const provider = input.provider ?? getAiProvider();
  const usageScope = { organizationId: employee.organizationId, employeeId: employee.id, service };
  const isOutboundIntroduction = firstOutboundAcceptance && !requestedCallback;
  const searchOfferings = isOpeningGreeting || isOutboundIntroduction;
  const query = searchOfferings
    ? "products OR services OR catalog OR sell OR offer OR price"
    : channel !== "web"
      ? buildPlaygroundKnowledgeQuery(userText, history)
      : userText;
  const embedding = await embedQuery(
    searchOfferings ? "What products or services does this business sell?" : query,
    requestId,
    usageScope,
  );
  let matches: KnowledgeMatch[] = [];

  try {
    matches =
      channel !== "internal"
        ? await searchPublicEmployeeKnowledge(
            service,
            employee.publicId,
            embedding,
            query,
          )
        : await searchEmployeeKnowledgeService(
            service,
            employee.id,
            embedding,
            query,
          );
  } catch (error) {
    logger.warn("brain.retrieval_failed", {
      requestId,
      organizationId: employee.organizationId,
      error,
    });
  }

  const knowledge = matches.slice(0, 6).map((match) => ({
    title: match.documentTitle,
    content: match.content,
  }));
  const retrievedTitles = uniqueTitles(matches);

  const openingFallback = "Good to hear from you. I don’t have a product overview here yet. Is there something specific you’re looking for?";
  if (isOpeningGreeting && knowledge.length === 0) {
    await persist(openingFallback, []);
    await audit("chat.replied", { citationCount: 0 });
    return { text: openingFallback, citations: [] };
  }

  const tools = listToolsForEmployee(employee.allowedTools, employee.organizationId, channel).filter(
    (tool) => !callDirection && !isOpeningGreeting && (!isContactQuestion || tool.name !== "request_human_handoff"),
  );
  const hasCalendarTools = tools.some((tool) => tool.name === "check_calendar_slot" || tool.name === "book_calendar_slot");
  const calendar = hasCalendarTools ? googleCalendarSettings(employee.organizationId) : undefined;
  const conversationMessages = buildConversationMessages(history);
  // The playground displays the greeting before the first stored message.
  const opening = callDirection
    ? callRehearsalOpening(callDirection, employee.name, organizationName, requestedCallback)
    : employee.greeting;
  if ((channel === "internal" || isOpeningGreeting) && opening.trim()) {
    if (history.length === 1 || callDirection) {
      conversationMessages.unshift({ role: "assistant", content: opening.slice(0, 2400) });
    }
  }

  const messages: ChatMessage[] = [
    {
      role: "system",
      content: buildSystemPrompt({ employee, organizationName, knowledge }) +
        (calendar
          ? `\nCurrent time is ${new Date().toISOString()}. The business calendar uses ${calendar.timezone}. Ask for an unambiguous slot before using a calendar tool. Report availability only from a calendar check. A free time is not a confirmed appointment.`
          : "") +
        (channel === "phone" && requestedCallback
          ? `\n${CALLBACK_REHEARSAL_INSTRUCTIONS} The customer has agreed to talk. Use short spoken replies. Only answer questions. No external actions are available.`
          : channel === "phone"
          ? "\nThis is an incoming phone call. Use short, spoken replies in the caller’s language. The opening greeting is already in the transcript. Only answer questions. No actions or callbacks are available on this line."
          : callDirection
          ? `\nPrivate phone rehearsal. ${requestedCallback ? CALLBACK_REHEARSAL_INSTRUCTIONS : CALL_REHEARSAL_INSTRUCTIONS[callDirection]} ${outboundAccepted ? " The customer has agreed to talk." : ""} Use brief, spoken replies and never claim to have placed a call, booked anything, or sent a follow-up. Do not flag knowledge gaps in this rehearsal.`
          : "") +
        (isOpeningGreeting
          ? "\nThe customer has just greeted you and already saw the opening greeting. Acknowledge them briefly without repeating the opener. Introduce the business by naming one or two products or services actually described in the knowledge excerpts. Then ask one helpful browsing question tied to those offerings. If the excerpts contain no product or service information, say you don’t have an overview and ask what they’re looking for. Do not list a full catalog, invent details, offer a handoff, or mark a greeting as a knowledge gap."
          : "") +
        (isContactQuestion
          ? "\nThe follow-up is already recorded. Answer the current contact question using only public business contact details from the knowledge excerpts. If no such details are available, say so. Do not ask for the customer's contact details or offer another follow-up."
          : ""),
    },
    ...conversationMessages,
  ];

  let completion: ChatCompletionResult;
  try {
    if (!provider.generateChat) {
      throw new AppError(
        "provider_unavailable",
        `Provider ${provider.id} does not support chat`,
      );
    }
    completion = await provider.generateChat({
      messages,
      channel,
      knowledge,
      tools: tools.length > 0 ? tools : undefined,
      requestId,
      temperature: 0.2,
      maxOutputTokens: 600,
    });
  } catch (error) {
    logger.error("brain.provider_failed", {
      requestId,
      provider: provider.id,
      organizationId: employee.organizationId,
      error,
    });
    await persist(SAFE_PROVIDER_FAILURE, [], { providerFailed: true });
    await audit("chat.provider_failed");
    return { text: SAFE_PROVIDER_FAILURE, citations: [] };
  }

  await recordProviderUsage(usageScope, requestId, "chat", [completion]);

  const contactExample = channel === "internal" &&
    /\b(?:number|phone|telephone|call|dial)\b/i.test(userText)
    ? " Playground example only: 1234567890 is a placeholder."
    : "";
  const toolCall = completion.toolCalls[0];
  if (callDirection && toolCall) {
    const text = channel === "phone"
      ? "I can answer questions on this line. I couldn’t carry out that request."
      : "This is a practice call. No action was taken.";
    await persist(text, []);
    await audit("chat.replied", { citationCount: 0 });
    return { text, citations: [] };
  }
  if (isOpeningGreeting && (toolCall || !completion.text.trim() ||
    completion.text.trim() === employee.greeting.trim())) {
    await persist(openingFallback, []);
    await audit("chat.replied", { citationCount: 0 });
    return { text: openingFallback, citations: [] };
  }
  if (isContactQuestion && toolCall?.name === "request_human_handoff") {
    const text = `I don’t have verified contact details to share. Your follow-up request is already recorded.${contactExample}`;
    await persist(text, []);
    await audit("chat.replied", { citationCount: 0 });
    return { text, citations: [] };
  }

  if (!toolCall) {
    const knowledgeMarker = /(?:^|\n)\s*\[KNOWLEDGE_GAP\]\s*$/u;
    const replyText = completion.text.replace(knowledgeMarker, "").trim();
    const guarded = guardAssistantOutput(replyText, {
      verifiedAction: false,
      retrievedTitles,
    });
    const knowledgeGap = (channel === "phone" || !callDirection) && !isOpeningGreeting && Boolean(replyText) && guarded.flagged.length === 0 &&
      (completion.knowledgeGap === true || knowledgeMarker.test(completion.text));
    const canFollowUp = tools.some((tool) => tool.name === "request_human_handoff");
    const text = knowledgeGap && canFollowUp
      ? `${guarded.text} ${KNOWLEDGE_FOLLOW_UP_OFFER}`
      : `${guarded.text}${knowledgeGap && isContactQuestion ? contactExample : ""}`;
    await persist(text, guarded.citations, {
      flagged: guarded.flagged,
      ...(knowledgeGap && { knowledgeGap: true, questionMessageId: userMessage.id }),
    });
    await audit("chat.replied", {
      citationCount: guarded.citations.length,
      flagged: guarded.flagged,
      ...(knowledgeGap && { knowledgeGap: true }),
    });
    return {
      text,
      citations: guarded.citations,
      flagged: guarded.flagged,
    };
  }

  const definition = getToolDefinition(toolCall.name);
  const toolBinding = definition?.binding?.(employee.organizationId);
  if (
    !definition ||
    !employee.allowedTools.includes(definition.name) ||
    (definition.binding && !toolBinding) ||
    (channel === "web" && !definition.public)
  ) {
    await persist(SAFE_TOOL_DENIED, []);
    await audit("tool.denied", { toolName: toolCall.name.slice(0, 80) });
    return { text: SAFE_TOOL_DENIED, citations: [] };
  }

  let args: Record<string, unknown>;
  try {
    const raw = JSON.parse(toolCall.arguments || "{}") as unknown;
    const parsed = definition.schema.safeParse(raw);
    if (!parsed.success) throw new Error("invalid tool arguments");
    args = parsed.data;
  } catch {
    await persist(SAFE_INVALID_TOOL_ARGS, []);
    await audit("tool.invalid_arguments", { toolName: definition.name });
    return { text: SAFE_INVALID_TOOL_ARGS, citations: [] };
  }

  const idempotencyKey = randomUUID();

  if (definition.requiresConfirmation) {
    const token = randomBytes(32).toString("base64url");
    const action = await insertAction(service, {
      organizationId: employee.organizationId,
      employeeId: employee.id,
      conversationId: conversation.id,
      toolName: definition.name,
      args: toolBinding ? { ...args, __toolBinding: toolBinding } : args,
      idempotencyKey,
      status: "proposed",
      confirmationTokenHash: hashToken(token),
      confirmationExpiresAt: new Date(
        Date.now() + CONFIRMATION_TTL_MS,
      ).toISOString(),
    });

    const summary = definition.summarize(args, employee.organizationId);
    const text = `Before I do that: ${summary} Confirm to proceed, or tell me what to change.`;

    await persist(text, [], {
      actionId: action.id,
      toolName: definition.name,
      summary,
      requiresConfirmation: true,
    });
    await audit("action.proposed", {
      actionId: action.id,
      toolName: definition.name,
    });

    return {
      text,
      citations: [],
      action: actionView(action.id, "awaiting_confirmation", summary, { token }),
    };
  }

  const action = await insertAction(service, {
    organizationId: employee.organizationId,
    employeeId: employee.id,
    conversationId: conversation.id,
    toolName: definition.name,
    args,
    idempotencyKey,
    status: "confirmed",
  });

  const leaseOwner = randomUUID();
  const claimed = await claimAction(service, action.id, leaseOwner);
  if (!claimed) {
    await persist(SAFE_ACTION_CONFLICT, []);
    await audit("action.claim_conflict", { actionId: action.id });
    return { text: SAFE_ACTION_CONFLICT, citations: [] };
  }

  return executeClaimedAction({
    service,
    employee,
    conversation,
    action: claimed,
    leaseOwner,
    definition,
    args,
    channel,
    actor,
  });
}

async function executeClaimedAction(input: {
  service: SupabaseClient;
  employee: BrainInput["employee"];
  conversation: ConversationRecord;
  action: ActionRecord;
  leaseOwner: string;
  definition: ToolDefinition;
  args: Record<string, unknown>;
  channel: BrainInput["channel"];
  actor: BrainActor;
}): Promise<BrainReply> {
  const {
    service,
    employee,
    conversation,
    action,
    leaseOwner,
    definition,
    args,
    channel,
    actor,
  } = input;

  const audit = async (
    event: string,
    metadata: Record<string, unknown> = {},
  ) =>
    recordAuditEvent(service, {
      organizationId: employee.organizationId,
      actorType: actor.type,
      actorId: actor.id,
      action: event,
      targetType: "brain_action",
      targetId: action.id,
      metadata: { channel, toolName: definition.name, ...metadata },
    });

  const persist = async (
    text: string,
    metadata: Record<string, unknown>,
    status?: ConversationRecord["status"],
  ) => {
    await insertMessage(service, {
      organizationId: employee.organizationId,
      conversationId: conversation.id,
      role: "assistant",
      content: text,
      citations: [],
      metadata: { actionId: action.id, toolName: definition.name, ...metadata },
    });
    await touchConversation(
      service,
      conversation.id,
      employee.organizationId,
      status,
    );
  };

  try {
    const execution = await definition.execute(
      {
        service,
        organizationId: employee.organizationId,
        employeeId: employee.id,
        conversationId: conversation.id,
        idempotencyKey: action.idempotencyKey,
        sessionId: conversation.sessionId ?? undefined,
      },
      args,
    );

    if (!execution.verified) {
      throw new ToolOutcomeUnknownError("Tool returned an unverified result");
    }

    const completed = await completeAction(service, {
      actionId: action.id,
      leaseOwner,
      fencingToken: action.fencingToken,
      result: {
        verified: true,
        summary: execution.summary,
        reference: execution.reference ?? null,
      },
    });

    if (!completed) {
      // The lease was lost between execution and persistence. The underlying
      // effect may have happened, so the honest state is uncertain.
      await markActionUncertain(service, {
        actionId: action.id,
        leaseOwner,
        fencingToken: action.fencingToken,
        reason: "lease lost before result persisted",
      }).catch((error) =>
        logger.error("brain.uncertain_persist_failed", {
          actionId: action.id,
          error,
        }),
      );
      await persist(SAFE_UNCERTAIN, { verified: false, uncertain: true });
      await audit("action.uncertain", { reason: "lease_lost" });
      return {
        text: SAFE_UNCERTAIN,
        citations: [],
        action: actionView(action.id, "uncertain", "Result could not be verified"),
      };
    }

    const text = `${execution.summary}${
      execution.reference ? ` Reference ${execution.reference}.` : ""
    }`;
    const guarded = guardAssistantOutput(text, {
      verifiedAction: true,
      retrievedTitles: [],
    });

    await persist(
      guarded.text,
      { verified: true, reference: execution.reference ?? null },
      definition.name === "request_human_handoff" ? "handoff" : undefined,
    );
    await audit("action.executed", {
      reference: execution.reference ?? null,
    });

    return {
      text: guarded.text,
      citations: [],
      action: actionView(action.id, "executed", execution.summary, {
        reference: execution.reference,
      }),
    };
  } catch (error) {
    if (error instanceof ToolOutcomeUnknownError) {
      await markActionUncertain(service, {
        actionId: action.id,
        leaseOwner,
        fencingToken: action.fencingToken,
        reason: "tool outcome unknown",
      }).catch((persistError) =>
        logger.error("brain.uncertain_persist_failed", {
          actionId: action.id,
          error: persistError,
        }),
      );
      await persist(SAFE_UNCERTAIN, { verified: false, uncertain: true });
      await audit("action.uncertain", { reason: "tool_timeout" });
      return {
        text: SAFE_UNCERTAIN,
        citations: [],
        action: actionView(
          action.id,
          "uncertain",
          "The outcome could not be confirmed",
        ),
      };
    }

    const safeReason = isAppError(error)
      ? error.publicMessage
      : "Tool execution failed";

    await failAction(service, {
      actionId: action.id,
      leaseOwner,
      fencingToken: action.fencingToken,
      error: safeReason,
    }).catch((persistError) =>
      logger.error("brain.failure_persist_failed", {
        actionId: action.id,
        error: persistError,
      }),
    );

    const text = isAppError(error) ? error.publicMessage : SAFE_TOOL_FAILURE;
    await persist(text, { verified: false, failed: true });
    await audit("action.failed", { reason: "tool_error" });

    return {
      text,
      citations: [],
      action: actionView(action.id, "failed", "The request did not complete"),
    };
  }
}

export async function confirmBrainAction(
  input: ConfirmActionInput,
): Promise<BrainReply> {
  const {
    service,
    employee,
    conversation,
    actionId,
    token,
    actor,
  } = input;

  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new AppError("validation", "Invalid confirmation token", {
      publicMessage: "That confirmation link is not valid.",
    });
  }

  const action = await getActionForConversation(service, {
    actionId,
    conversationId: conversation.id,
    employeeId: employee.id,
    organizationId: employee.organizationId,
  });

  if (!action || action.status !== "proposed") {
    throw new AppError("conflict", "Confirmation is no longer valid", {
      publicMessage: SAFE_ACTION_CONFLICT,
    });
  }

  const definition = getToolDefinition(action.toolName);
  if (!definition) {
    throw new AppError("validation", "Unknown tool in action", {
      publicMessage: "That request is no longer supported.",
    });
  }

  const leaseOwner = randomUUID();
  const claimed = await confirmAndClaimAction(service, {
    actionId,
    tokenHash: hashToken(token),
    leaseOwner,
  });

  if (!claimed) {
    throw new AppError("conflict", "Confirmation was already consumed", {
      publicMessage: SAFE_ACTION_CONFLICT,
    });
  }

  const { __toolBinding, ...boundArguments } = action.arguments;
  const currentBinding = definition.binding?.(employee.organizationId);
  const allowed =
    employee.allowedTools.includes(definition.name) &&
    (!definition.binding || (Boolean(currentBinding) && currentBinding === __toolBinding)) &&
    (conversation.channel === "internal" || definition.public);

  if (!allowed) {
    await failAction(service, {
      actionId,
      leaseOwner,
      fencingToken: claimed.fencingToken,
      error: "Tool is no longer permitted for this employee",
    }).catch(() => undefined);

    throw new AppError("forbidden", "Tool no longer permitted", {
      publicMessage:
        "That action is no longer permitted. No side effect was performed.",
    });
  }

  await insertMessage(service, {
    organizationId: employee.organizationId,
    conversationId: conversation.id,
    role: "system",
    content: "Customer confirmed the proposed action.",
    metadata: { actionId, toolName: definition.name },
  });

  const parsed = definition.schema.safeParse(definition.binding ? boundArguments : action.arguments);
  if (!parsed.success) {
    await failAction(service, {
      actionId,
      leaseOwner,
      fencingToken: claimed.fencingToken,
      error: "Stored action arguments failed validation",
    }).catch(() => undefined);
    throw new AppError("validation", "Stored action arguments are invalid", {
      publicMessage: "That action could not be completed. No side effect was performed.",
    });
  }

  return executeClaimedAction({
    service,
    employee,
    conversation,
    action: claimed,
    leaseOwner,
    definition,
    args: parsed.data,
    channel: conversation.channel,
    actor,
  });
}

export type { BrainInput, BrainReply } from "./types";
