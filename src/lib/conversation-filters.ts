export const CONVERSATION_CHANNELS = [
  { value: "web", label: "Web chat" },
  { value: "phone", label: "Phone" },
  { value: "internal", label: "Playground" },
  { value: "whatsapp", label: "WhatsApp activity" },
] as const;

export const CONVERSATION_STATUSES = [
  { value: "open", label: "Open", badge: "badge badge-accent" },
  { value: "handoff", label: "Handoff", badge: "badge badge-warn" },
  { value: "closed", label: "Closed", badge: "badge" },
] as const;

type SearchParams = Record<string, string | string[] | undefined>;

export function readConversationFilters(params: SearchParams) {
  const channel = CONVERSATION_CHANNELS.find((option) => option.value === params.channel)?.value;
  const status = CONVERSATION_STATUSES.find((option) => option.value === params.status)?.value;
  const page = readPage(params.page);
  return { channel, status, knowledgeGap: params.review === "knowledge-gap", page };
}

export function readPage(value: SearchParams[string]) {
  return typeof value === "string" && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 1;
}

export type ConversationFilters = ReturnType<typeof readConversationFilters>;

export function conversationQuery(filters: ConversationFilters, page = filters.page) {
  const params = new URLSearchParams();
  if (filters.channel) params.set("channel", filters.channel);
  if (filters.status) params.set("status", filters.status);
  if (filters.knowledgeGap) params.set("review", "knowledge-gap");
  if (page >= 2 && page <= 9999) params.set("page", String(page));
  return params.size ? `?${params}` : "";
}

const activityTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export function formatConversationTime(value: string) {
  return activityTime.format(new Date(value));
}
