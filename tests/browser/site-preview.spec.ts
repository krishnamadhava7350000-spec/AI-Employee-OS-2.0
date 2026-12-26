import { expect, test, type Page } from "@playwright/test";

function attachDiagnostics(page: Page) {
  const pageErrors: string[] = [];
  const badResponses: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) {
      badResponses.push(`${response.status()} ${response.url()}`);
    }
  });
  return { pageErrors, badResponses };
}

test("public homepage, Workloom demo, and /pricing plan matrix work cleanly across desktop and mobile", async ({ page }) => {
  const { pageErrors, badResponses } = attachDiagnostics(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Work in.");
  await expect(page.getByRole("button", { name: "Knowledge question" })).toBeVisible();

  await page.getByRole("button", { name: "Knowledge question" }).click();
  await expect(page.getByText(/How long do I have to return an order/)).toBeVisible();
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reset", exact: true })).toBeEnabled();

  for (const planName of [
    "Workspace & Playground",
    "Usage & Customer Pricing",
    "Phone & WhatsApp Rollout",
  ]) {
    await expect(page.locator("#pricing").getByRole("heading", { name: planName })).toBeVisible();
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("navigation", { name: "Product" }).getByRole("link", { name: "Plans & pricing" }).click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.getByRole("heading", { level: 1, name: /Transparent plans/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What is included at every stage." })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  for (const url of ["/", "/pricing"]) {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(url);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), url).toBe(true);
  }

  expect(pageErrors).toEqual([]);
  expect(badResponses).toEqual([]);
});

test("auth pages, setup, health endpoint, and protected workspace redirects respond cleanly", async ({ page, request }) => {
  const { pageErrors, badResponses } = attachDiagnostics(page);

  const health = await request.get("/api/health");
  expect([200, 503]).toContain(health.status());
  const healthJson = await health.json();
  expect(healthJson).toHaveProperty("status");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/setup");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.goto("/login");
  if (!page.url().endsWith("/setup")) {
    const quickNav = page.getByRole("navigation", { name: "Quick links" });
    await expect(quickNav.getByRole("link", { name: /Home/ })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "Plans & pricing" })).toBeVisible();
    await quickNav.getByRole("link", { name: "Plans & pricing" }).click();
    await expect(page).toHaveURL(/\/pricing$/);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/login");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    for (const protectedPath of ["/dashboard", "/analytics", "/billing/plans", "/team", "/settings"]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login\?next=/);
    }
  } else {
    for (const protectedPath of ["/dashboard", "/analytics", "/billing/plans"]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/setup$/);
    }
  }

  expect(pageErrors).toEqual([]);
  expect(badResponses).toEqual([]);
});
