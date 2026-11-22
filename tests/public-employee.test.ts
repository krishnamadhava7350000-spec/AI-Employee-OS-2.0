import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { getEmployeeByPublicId } from "@/lib/data/employees";

it("treats a malformed public employee ID as missing without querying Supabase", async () => {
  const from = vi.fn();
  const supabase = { from } as unknown as SupabaseClient;

  await expect(getEmployeeByPublicId(supabase, "nonexistent-employee-id"))
    .resolves.toBeNull();
  expect(from).not.toHaveBeenCalled();
});
