"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOrganizationContext } from "@/lib/auth/session";
import { canManageOrganization } from "@/lib/auth/roles";
import { exotelCallSid, exotelConfig, readExotelCall } from "@/lib/phone/exotel";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export async function importCall(form: FormData) {
  const { activeOrganization, role } = await requireOrganizationContext();
  const config = exotelConfig();
  if (!canManageOrganization(role) || config?.organizationId !== activeOrganization.id || !config) {
    redirect("/calls?result=unavailable");
  }
  const sid = exotelCallSid.safeParse(form.get("sid"));
  if (!sid.success) redirect("/calls?result=invalid");
  try {
    const event = await readExotelCall(config, sid.data);
    const { error } = await createSupabaseServiceClient().rpc("record_phone_call_event", event);
    if (error) throw error;
  } catch {
    redirect("/calls?result=failed");
  }
  revalidatePath("/calls");
  redirect("/calls?result=synced");
}
