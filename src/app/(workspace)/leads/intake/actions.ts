"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";

export async function saveIntakeKey(org: string, employee: string, hash: string | null) {
  const context = await requireOrganizationContext();
  if (
    !canManageOrganization(context.role) ||
    context.activeOrganization.id !== org ||
    !z.uuid().safeParse(employee).success ||
    !z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable()
      .safeParse(hash).success
  )
    return false;
  const result = await context.supabase.rpc("set_intake_key", {
    p_org: org,
    p_employee: employee,
    p_hash: hash,
  });
  return !result.error;
}

export async function markReviewed(form: FormData) {
  const context = await requireOrganizationContext();
  const task = z.uuid().safeParse(form.get("task"));
  if (
    !task.success ||
    !canManageOrganization(context.role) ||
    context.activeOrganization.id !== form.get("org")
  )
    redirect("/leads");
  const result = await context.supabase.rpc("finish_intake_task", {
    p_org: context.activeOrganization.id,
    p_task: task.data,
  });
  revalidatePath("/leads/intake");
  redirect("/leads/intake?result=" + (result.error ? "changed" : "reviewed"));
}
