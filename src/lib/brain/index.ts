import "server-only";

import {
  callRehearsalOpening, INCOMING_CALL_INSTRUCTIONS,
  callerWantsToEnd, callTextKey, isPlainCallAgreement, outboundPermission, stripUnrequestedSignOff,
} from "./call-rehearsal";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError, isAppError, ToolOutcomeUnknownError } from "@/lib/errors";
import { embedQuery } from "@/lib/knowledge/embed";
import { applyProfileRevision } from "@/lib/data/revisions";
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
import { buildConversationMessages, buildSystemPrompt, promptExcerpts } from "./prompt";
import {
  claimAction,
  completeAction,
  getVerifiedActionReceipt,
  type VerifiedActionReceipt,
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
  type ToolExecution,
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
    organizationName,
    conversation,
    channel,
    actor,
  } = input;
  const employee = applyProfileRevision(input.employee, conversation.revision);

  const callDirection = channel === "phone" ? (input.callDirection ?? "inbound") : channel === "internal" ? input.callDirection : undefined;
  const requestedCallback = callDirection === "outbound" && (channel === "phone" || input.requestedCallback === true);
  const requestId = randomUUID();
  const userText = input.userText.trim().slice(0, channel === "web" ? 2000 : 4000);
  const screen = screenInput(userText);
  const callHistory = callDirection ? await listRecentMessages(service, conversation.id, 18) : undefined;
  const previousCallReply = callHistory?.findLast(({ role }) => role === "assistant");
  const telugu = /[\u0c00-\u0c7f]/u.test(userText);
  if (callDirection && (conversation.status === "closed" ||
      previousCallReply?.metadata.callEnded === true || previousCallReply?.metadata.outboundEnded === true)) {
    return { text: telugu ? "ఈ కాల్ ముగిసింది." : "This call has ended.", citations: [], endCall: true };
  }
  let outboundAccepted = callDirection === "outbound" && Boolean(callHistory?.some(({ role, metadata, content }) =>
    role === "assistant" ? metadata.outboundAccepted === true
      : role === "user" && metadata.callDirection === "outbound" && metadata.risk !== "high" &&
        outboundPermission(content) === "accepted",
  ));

  const userMessage = await insertMessage(service, {
    organizationId: employee.organizationId,
    conversationId: conversation.id,
    role: "user",
    content: userText,
    metadata: { channel, risk: screen.risk, profileRevision: conversation.revision?.revision, ...(callDirection && { callDirection }), ...(requestedCallback && { requestedCallback }) },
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
      metadata: { ...metadata, ...(outboundAccepted && { outboundAccepted: true }) },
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

  const history = callHistory
    ? [...callHistory.slice(-17), userMessage]
    : await listRecentMessages(service, conversation.id, 18);
  const lastAssistant = history.findLast((message) => message.role === "assistant");
  const lastMetadata = lastAssistant?.metadata;
  let firstOutboundAcceptance = false;
  const finishCall = async (text: string) => {
    await persist(text, [], { callEnded: true }, "closed");
    await audit("chat.replied", { citationCount: 0, callEnded: true });
    return { text, citations: [], endCall: true };
  };
  if (callDirection && callerWantsToEnd(userText, callDirection === "outbound")) {
    return finishCall(callDirection === "inbound"
      ? (telugu ? "కాల్ చేసినందుకు ధన్యవాదాలు. వీడ్కోలు." : "Thanks for calling. Goodbye.")
      : (telugu ? "సరే. మీ సమయానికి ధన్యవాదాలు." : "Of course. Thank you for your time."));
  }
  if (callDirection === "outbound" && !outboundAccepted) {
    const response = outboundPermission(userText);
    if (response === "declined") {
      return finishCall(telugu ? "సరే. మీ సమయానికి ధన్యవాదాలు." : "Of course. Thank you for your time.");
    }
    if (response === "unclear") {
      if (callHistory?.some(({ role, metadata }) => role === "assistant" && metadata.outboundPermissionPrompt === true) ||
          ["is now a good time to talk", "ఇప్పుడు మాట్లాడవచ్చా"].includes(callTextKey(previousCallReply?.content ?? ""))) {
        return finishCall(telugu ? "సరే. మీ సమయానికి ధన్యవాదాలు." : "I’ll let you go. Thank you for your time.");
      }
      const purpose = requestedCallback ? "I’m returning your requested call." : "I’m calling to introduce our business.";
      const text = telugu ? "కొద్దిసేపు మాట్లాడవచ్చా?"
        : /\b(?:who (?:is this|are you)|what is this about|why are you calling)\b/iu.test(userText)
          ? `This is ${employee.name}, the AI assistant for ${organizationName}. ${purpose} May I continue?`
          : "May I continue for a moment?";
      await persist(text, [], { outboundPermissionPrompt: true });
      await audit("chat.replied", { citationCount: 0 });
      return { text, citations: [] };
    }
    firstOutboundAcceptance = true;
    outboundAccepted = true;
    if (requestedCallback && isPlainCallAgreement(userText)) {
      const text = telugu ? "ధన్యవాదాలు. మీకు ఎలా సహాయం చేయగలను?" : "Thanks. What can I help you with today?";
      await persist(text, []);
      await audit("chat.replied", { citationCount: 0 });
      return { text, citations: [] };
    }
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
  const isOutboundIntroduction = firstOutboundAcceptance && !requestedCallback && isPlainCallAgreement(userText);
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

  const knowledge = promptExcerpts(matches.filter((match) => Number.isFinite(match.similarity) && match.similarity > 0).slice(0, 6).map((match) => ({
    documentId: match.documentId,
    chunkId: match.chunkId,
    title: match.documentTitle,
    content: match.content,
  })));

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
    if (history.length === 1) {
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
        (callDirection
          ? `\n${channel === "internal" ? "Private phone rehearsal. " : ""}${callDirection === "inbound"
            ? INCOMING_CALL_INSTRUCTIONS
            : requestedCallback
              ? "This is a requested service callback. The customer has already agreed to talk. Answer the question they raised. Do not pitch products or invent a previous conversation."
              : isOutboundIntroduction
                ? "The customer has already agreed to a sales introduction. Briefly mention one or two offerings from the approved knowledge and ask one relevant question."
                : "The customer has already agreed to continue this sales call. Answer their latest question directly and avoid restarting the pitch."
          } Use brief, spoken replies in the caller’s language. The opening greeting has already happened. Do not restart the conversation or say goodbye during an active exchange. Use at most one focused question. Do not promise or perform external actions.${channel === "internal" ? " Do not flag knowledge gaps in this rehearsal." : ""}`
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
      maxOutputTokens: callDirection ? 240 : 600,
    });
  } catch (error) {
    logger.error("brain.provider_failed", {
      requestId,
      provider: provider.id,
      organizationId: employee.organizationId,
      error,
    });
    const text = callDirection
      ? (lastMetadata?.providerFailed === true
        ? (telugu ? "ఆ సమాచారాన్ని ఇప్పటికీ నిర్ధారించలేకపోతున్నాను." : "I still can’t verify that information for you.")
        : (telugu ? "క్షమించండి, ఆ సమాచారాన్ని ఇప్పుడు చూడలేకపోతున్నాను." : "I’m having trouble checking that information right now."))
      : SAFE_PROVIDER_FAILURE;
    await persist(text, [], { providerFailed: true });
    await audit("chat.provider_failed");
    return { text, citations: [] };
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
    const rawReply = completion.text.replace(knowledgeMarker, "").trim();
    const replyText = callDirection ? stripUnrequestedSignOff(rawReply) : rawReply;
    if (callDirection && callHistory) {
      const replyKey = callTextKey(replyText);
      const replyDigest = replyKey ? hashToken(replyKey) : undefined;
      const precedingQuestion = callHistory.findLast(({ role }) => role === "user");
      const sameQuestion = precedingQuestion && callTextKey(precedingQuestion.content) === callTextKey(userText);
      const explicitlyRepeats = /^(?:could you |can you |please )?(?:repeat|say that again)\b/iu.test(userText);
      const repeatsOpening = replyKey === callTextKey(opening) ||
        /^(?:is now a good time(?: to talk| for a quick introduction)?|may i continue(?: for a moment)?|ఇప్పుడు మాట్లాడవచ్చా|కొద్దిసేపు మాట్లాడవచ్చా)$/u.test(replyKey);
      const priorAnswerMatches = callHistory.slice(-6).some(({ role, content }) =>
        role === "assistant" && callTextKey(content) === replyKey,
      );
      const repeatedSuppressedReply = replyDigest !== undefined && lastMetadata?.callSuppressedReply === replyDigest;
      const duplicate = !sameQuestion && !explicitlyRepeats && (priorAnswerMatches || repeatedSuppressedReply) && completion.knowledgeGap !== true &&
        !knowledgeMarker.test(completion.text);
      if (!replyKey || repeatsOpening || duplicate) {
        const clarify = lastMetadata?.callReplyRecovery !== "clarified";
        const text = clarify
          ? (telugu ? "మీరు ఏ వివరాన్ని తెలుసుకోవాలనుకుంటున్నారు?" : "I may have missed that. Which detail would you like me to check?")
          : (telugu ? "ఆ వివరాన్ని ఇప్పుడే నిర్ధారించలేకపోతున్నాను." : "I can’t verify that detail right now.");
        await persist(text, [], { callReplyRecovery: clarify ? "clarified" : "unverified", ...(replyDigest && { callSuppressedReply: replyDigest }) });
        await audit("chat.replied", { callReplyRecovery: true });
        return { text, citations: [] };
      }
    }
    const guarded = guardAssistantOutput(replyText, {
      verifiedAction: false,
      excerpts: knowledge,
      knowledgeGap: completion.knowledgeGap === true || knowledgeMarker.test(completion.text),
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
      citations: guarded.citations.map(({ title }) => ({ title })),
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

  const lease = { actionId: action.id, leaseOwner, fencingToken: action.fencingToken };
  const logWrite = (error: unknown) => logger.error("brain.receipt_persist_failed", { actionId: action.id, error });
  const readReceipt = () => getVerifiedActionReceipt(service, action).catch((error) => {
    logWrite(error);
    return null;
  });

  async function verified(receipt: VerifiedActionReceipt): Promise<BrainReply> {
    const text = receipt.summary + (receipt.reference ? ` Reference ${receipt.reference}.` : "");
    const guarded = guardAssistantOutput(text, { verifiedAction: true, excerpts: [] });
    if (!receipt.timelineRecorded) {
      await persist(guarded.text, { verified: true, reference: receipt.reference ?? null },
        definition.name === "request_human_handoff" ? "handoff" : undefined).catch(logWrite);
    }
    await audit("action.executed", { reference: receipt.reference ?? null }).catch(logWrite);
    return {
      text: guarded.text, citations: [],
      action: actionView(action.id, "executed", receipt.summary, { reference: receipt.reference }),
    };
  }

  async function uncertain(reason: string): Promise<BrainReply> {
    await markActionUncertain(service, { ...lease, reason }).catch(logWrite);
    // A commit may have succeeded even when the preceding response was lost.
    const recorded = await readReceipt();
    if (recorded) return verified(recorded);
    await persist(SAFE_UNCERTAIN, { verified: false, uncertain: true }).catch(logWrite);
    await audit("action.uncertain", { reason }).catch(logWrite);
    return {
      text: SAFE_UNCERTAIN, citations: [],
      action: actionView(action.id, "uncertain", "The outcome could not be confirmed"),
    };
  }

  let execution: ToolExecution;
  try {
    execution = await definition.execute({
      service, organizationId: employee.organizationId, employeeId: employee.id,
      conversationId: conversation.id, idempotencyKey: action.idempotencyKey,
      sessionId: conversation.sessionId ?? undefined,
    }, args);
  } catch (error) {
    const recorded = await readReceipt();
    if (recorded) return verified(recorded);
    if (error instanceof ToolOutcomeUnknownError) return uncertain("tool_outcome_unknown");
    const reason = isAppError(error) ? error.publicMessage : "Tool execution failed";
    await failAction(service, { ...lease, error: reason }).catch(logWrite);
    const text = isAppError(error) ? error.publicMessage : SAFE_TOOL_FAILURE;
    await persist(text, { verified: false, failed: true }).catch(logWrite);
    await audit("action.failed", { reason: "tool_error" }).catch(logWrite);
    return {
      text, citations: [],
      action: actionView(action.id, "failed", "The request did not complete"),
    };
  }

  if (!execution.verified) return uncertain("tool_outcome_unknown");

  // Side-effecting tools commit their receipt and timeline with the effect.
  // Receipt-only retries below never invoke the tool or consume an approval.
  if (definition.requiresConfirmation) {
    const recorded = await readReceipt();
    if (recorded) return verified(recorded);
  }
  const result = { verified: true, summary: execution.summary, reference: execution.reference ?? null };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (await completeAction(service, { ...lease, result })) return verified(execution);
      break; // A false result means the fence cannot authorize this write.
    } catch (error) {
      logWrite(error);
      const recorded = await readReceipt();
      if (recorded) return verified(recorded);
    }
  }
  return uncertain("receipt_unconfirmed");
}

export async function confirmBrainAction(
  input: ConfirmActionInput,
): Promise<BrainReply> {
  const {
    service,
    conversation,
    actionId,
    token,
    actor,
  } = input;
  const employee = applyProfileRevision(input.employee, conversation.revision);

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
