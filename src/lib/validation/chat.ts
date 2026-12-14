import { z } from "zod";
import { CALL_DIRECTIONS } from "@/lib/brain/call-rehearsal";

export const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    "Invalid id",
  );

export const publicMessageSchema = z
  .string()
  .trim()
  .min(2, "Type at least 2 characters")
  .max(2000, "Keep messages under 2,000 characters");

export const internalMessageSchema = z
  .string()
  .trim()
  .min(1, "Type a message")
  .max(4000, "Keep messages under 4,000 characters");

export const publicChatRequestSchema = z.object({
  message: publicMessageSchema,
  turnId: uuidSchema.optional(),
});

export const internalChatRequestSchema = z.object({
  message: internalMessageSchema,
  revision: z.number().int().positive().max(2147483647).optional(),
  conversationId: uuidSchema.optional(),
  callDirection: z.enum(CALL_DIRECTIONS).optional(),
  requestedCallback: z.literal(true).optional(),
});

export const confirmationRequestSchema = z.object({
  actionId: uuidSchema,
  token: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/, "Invalid confirmation token"),
});

export const internalConfirmationRequestSchema = confirmationRequestSchema.extend({
  conversationId: uuidSchema,
});
