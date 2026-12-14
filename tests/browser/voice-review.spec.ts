import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";

test("review worksheet requires permission and ratings and exports only reviewed turns offline", async ({
  page,
}) => {
  const remote: string[] = [];
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) remote.push(r.url());
  });
  await page.setViewportSize({ width: 360, height: 800 });
  const worksheet = await readFile(resolve("docs/voice-review.html"), "utf8");
  await page.setContent(worksheet);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.locator("option").first()).toHaveText("Telugu");
  await expect(page.locator("#locale option")).toHaveCount(14);
  const submit = page.getByRole("button", { name: "Add reviewed turn" });
  await submit.click();
  await expect(page.locator("#download")).toBeDisabled();
  await page.locator("#adapter").fill("fixture");
  for (const code of await page
    .locator("#locale option")
    .evaluateAll((options) => options.map((o) => o.getAttribute("value")!))) {
    await page.locator("#locale").selectOption(code);
    await expect(page.locator("#consent")).not.toBeChecked();
    await page.locator("#trial").fill(code.replace("-", "_"));
    await page.locator("#permission").fill("test_only");
    await page.locator("#native").check();
    await page.locator("#transcript").fill(await page.locator("#reference").inputValue());
    for (const [id, v] of Object.entries({ end: "100", start: "400", clarity: "4", voice: "4" }))
      await page.locator("#" + id).fill(v);
    await page.locator("#outcome").selectOption("pass");
    if (code === "te-IN") {
      await submit.click();
      await expect(page.locator("#download")).toBeDisabled();
    }
    await page.locator("#consent").check();
    await submit.click();
    await expect(page.locator("#message")).toBeEmpty();
  }
  await expect(page.locator("#count")).toHaveText("14 turns added");
  const pending = page.waitForEvent("download");
  await page.locator("#download").click();
  const result = await pending;
  const data = JSON.parse(await readFile(await result.path(), "utf8"));
  expect(data).toHaveLength(14);
  expect(data[0]).toMatchObject({
    consent: true,
    native_review: true,
    locale: "te-IN",
    entities: ["10"],
    first_audible_ms: 400,
  });
  expect(remote).toEqual([]);
  await page.reload();
  await page.setContent(worksheet);
  await expect(page.locator("#download")).toBeDisabled();
});
