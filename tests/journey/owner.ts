import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

export async function owner(page: Page) {
  const url = "http://127.0.0.1:56321";
  expect(process.env.TEST_CUSTOMER_JOURNEY).toBe("1");
  expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toBe(url);
  const auth = { persistSession: false, autoRefreshToken: false };
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth });
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth });
  const email = randomUUID() + "@example.test",
    password = randomUUID();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  expect(user.error).toBeNull();
  expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
  const org = await client.rpc("create_organization", {
    p_name: "Test team",
    p_slug: "test-" + randomUUID(),
  });
  expect(org.error).toBeNull();
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/dashboard", { timeout: 15000 });
  return { admin, client, organization_id: org.data as string, created_by: user.data.user!.id };
}
