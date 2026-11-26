"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { FOLLOW_UP_STATUSES, updateFollowUp } from "@/lib/data/follow-ups";
import { isAppError } from "@/lib/errors";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { sendWhatsAppFollowup, whatsappNumber, whatsappSendingSettings } from "@/lib/whatsapp/meta";
import { uuidSchema } from "@/lib/validation/chat";

const updateSchema = z.object({
  id: uuidSchema,
  updatedAt: z.iso.datetime({ offset: true }),
  assignedTo: z.union([uuidSchema, z.literal("")]),
  status: z.enum(FOLLOW_UP_STATUSES),
});

function fail(message: string, reference?: string): never {
  const query = new URLSearchParams({ error: message });
  if (reference) query.set("reference", reference);
  redirect(`/follow-ups?${query}`);
}

export async function updateFollowUpAction(formData: FormData) {
  const context = await requireOrganizationContext();
  if (!canManageOrganization(context.role)) fail("Only owners and admins can manage follow-up requests.");

  const parsed = updateSchema.safeParse({
    id: formData.get("id"),
    updatedAt: formData.get("updatedAt"),
    assignedTo: formData.get("assignedTo"),
    status: formData.get("status"),
  });
  if (!parsed.success) fail("The follow-up update was invalid. Reload the inbox and try again.");

  const reference = parsed.data.id.slice(0, 8).toLowerCase();
  try {
    await updateFollowUp(context.supabase, context.activeOrganization.id, {
      ...parsed.data,
      assignedTo: parsed.data.assignedTo || null,
    });
  } catch (error) {
    fail(isAppError(error) ? error.publicMessage : "The follow-up could not be updated.", reference);
  }

  revalidatePath("/follow-ups");
  redirect(`/follow-ups?reference=${reference}&saved=1`);
}

export async function sendWhatsAppFollowUpAction(formData: FormData) {
  const context = await requireOrganizationContext();
  const config = whatsappSendingSettings();
  if (!canManageOrganization(context.role) || config?.organization !== context.activeOrganization.id) {
    fail("WhatsApp sending is unavailable for this workspace.");
  }
  const id = uuidSchema.safeParse(formData.get("id"));
  const contact = formData.get("recipient");
  const reference = id.success ? id.data.slice(0, 8).toLowerCase() : undefined;
  const number = typeof contact === "string" && contact.length <= 32 ? whatsappNumber(contact) : undefined;
  if (!id.success || !number || formData.get("optIn") !== "yes") {
    fail("Enter an international WhatsApp number and confirm that the customer opted in.", reference);
  }

  let outcome: string;
  try {
    outcome = await sendWhatsAppFollowup(createSupabaseServiceClient(), config, id.data, context.user.id, number);
  } catch {
    outcome = "unavailable";
  }
  revalidatePath("/follow-ups");
  redirect(`/follow-ups?${new URLSearchParams({ reference: id.data.slice(0, 8), whatsapp: outcome })}`);
}
