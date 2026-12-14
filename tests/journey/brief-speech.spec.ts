import { test, expect } from "@playwright/test";
import { resolve } from "node:path";
import { owner } from "./owner";

const fixture = process.env.JOURNEY_TELUGU_WAV;
if (fixture) {
  test.use({
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--use-file-for-fake-audio-capture=" + resolve(fixture),
      ],
    },
  });
  test("records synthetic Telugu, discards locally, recognizes it and edits the draft", async ({
    page,
  }, info) => {
    test.setTimeout(90000);
    await owner(page);
    await page.goto("/employees/new");
    const builder = page.getByRole("region", { name: "Describe the job" });
    const brief = builder.getByLabel("Job brief", { exact: true });
    const record = builder.getByRole("button", { name: "Record Telugu brief" });
    const stop = builder.getByRole("button", { name: "Stop and review" });
    let sent = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/api/employees/brief-speech")) sent++;
    });
    await page.setViewportSize({ width: 375, height: 900 });
    await record.click();
    await expect(stop).toBeVisible();
    await expect(brief).not.toBeEditable();
    await builder.getByRole("button", { name: "Discard recording" }).click();
    await expect(brief).toBeEditable();
    await record.click();
    await expect(stop).toBeVisible();
    // Capture the complete phrase at its actual playback speed.
    await page.waitForTimeout(4150);
    await stop.click();
    await expect(builder.locator("audio")).toBeVisible();
    await expect(page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).resolves.toBe(true);
    expect(sent).toBe(0);
    await builder.screenshot({ path: info.outputPath("review.png") });
    const response = page.waitForResponse((r) => r.url().endsWith("/api/employees/brief-speech"));
    await builder.getByRole("button", { name: "Send for transcription" }).click();
    expect((await response).status()).toBe(200);
    await expect(brief).toBeEditable();
    await expect(brief).toHaveValue(/బుకింగ్.*పేరు.*తేదీ.*అడగండి/);
    expect(sent).toBe(1);
    await expect(builder.locator("audio")).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await builder.screenshot({ path: info.outputPath("recognized.png") });
    await brief.fill((await brief.inputValue()).replace("తేదీ", "సమయం"));
    await builder.getByRole("button", { name: "Build draft" }).click();
    await expect(builder.getByText("Customer name · Preferred time", { exact: true })).toBeVisible();
    await expect(builder.getByText(/Preferred date/)).toHaveCount(0);
    await builder.screenshot({ path: info.outputPath("corrected.png") });
    await builder.getByRole("button", { name: "Apply to form" }).click();
    await expect(page.locator('input[name="captureFields"][value="time"]')).toBeChecked();
    await expect(page.locator('input[name="captureFields"][value="date"]')).not.toBeChecked();
  });
} else {
  test("the optional recording path is disabled without a configured recognizer", async ({ page }) => {
    await owner(page);
    await page.goto("/employees/new");
    await expect(page.getByLabel("Job brief", { exact: true })).toBeEditable();
    await expect(page.getByRole("button", { name: "Record Telugu brief" })).toHaveCount(0);
    expect((await page.request.post("/api/employees/brief-speech")).status()).toBe(404);
  });
}
