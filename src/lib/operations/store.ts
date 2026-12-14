import "server-only";
import { redirect } from "next/navigation";
import { requireOrganizationContext } from "@/lib/auth/session";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { createTrial, TrialError, type Trial } from "./trial";
import { expireRecording, type Vault, type TrialNotice } from "./audio";
import { newContract, type Contract } from "./connectors";
import type { BookingDesk, Route, Thread } from "./routing";

export type Studio = Trial & {
  desk: BookingDesk;
  vault?: Vault;
  notice?: TrialNotice;
  store: Contract;
  route?: Route;
  report?: string;
  threads: Record<string, Thread>;
  profiles: Record<string, Trial["settings"]>;
};
export function initial(org: string): Studio {
  return {
    ...createTrial(org, Date.UTC(2027, 0, 4, 5)),
    desk: { supportAccess: false, slots: {} },
    store: newContract(),
    threads: {},
    profiles: {},
  };
}
export async function loadStudio() {
  const { activeOrganization, user, role } = await requireOrganizationContext();
  if (role !== "owner") redirect("/calls");
  const auth = { tenant: activeOrganization.id, actor: user.id, owner: true };
  const db = createSupabaseServiceClient();
  const scope = { p_org: auth.tenant, p_user: auth.actor };
  const { data, error } = await db.rpc("operations_read", scope);
  if (error) throw new TrialError("Trial storage unavailable. Check the operations migration.");
  const s: Studio = data?.state ?? initial(auth.tenant);
  if (s.tenant !== auth.tenant || s.schema !== 1) throw new TrialError("Invalid trial version.");
  const revision: number = data?.revision ?? 0;
  if (s.vault) expireRecording(s.vault, s.now);
  const commit = async () => {
    const saved = await db.rpc("operations_commit", { ...scope, p_version: revision, p_state: s });
    if (saved.error || saved.data !== revision + 1)
      throw new TrialError("This workspace changed or could not be saved. Refresh and retry.");
  };
  return { s, auth, revision, commit };
}
