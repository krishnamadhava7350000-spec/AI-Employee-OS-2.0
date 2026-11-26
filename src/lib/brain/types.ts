import type { CallDirection } from "./call-rehearsal";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EmployeeRecord } from "@/lib/data/employees";
import type { AiProvider } from "@/lib/providers/types";
import type { ConversationRecord } from "./repository";

export type BrainChannel = "web" | "internal" | "phone";

export type BrainActor = {
  type: "customer" | "user";
  id: string;
};

export type BrainInput = {
  service: SupabaseClient;
  employee: EmployeeRecord;
  organizationName: string;
  conversation: ConversationRecord;
  userText: string;
  callDirection?: CallDirection;
  requestedCallback?: boolean;
  channel: BrainChannel;
  actor: BrainActor;
  /** Tests inject a provider; production uses the configured adapter. */
  provider?: AiProvider;
};

export type BrainCitation = {
  documentId?: string;
  title: string;
};

export type BrainActionView = {
  id: string;
  status: "awaiting_confirmation" | "executed" | "failed" | "uncertain";
  summary: string;
  token?: string;
  reference?: string;
};

export type BrainReply = {
  text: string;
  citations: BrainCitation[];
  action?: BrainActionView;
  blocked?: boolean;
  endCall?: boolean;
  flagged?: string[];
};

export type ConfirmActionInput = {
  service: SupabaseClient;
  employee: EmployeeRecord;
  organizationName: string;
  conversation: ConversationRecord;
  actionId: string;
  token: string;
  actor: BrainActor;
  provider?: AiProvider;
};
