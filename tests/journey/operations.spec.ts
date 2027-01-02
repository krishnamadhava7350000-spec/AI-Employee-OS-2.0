import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { owner } from "./owner";

function controls(page: Page) {
  const tab = async (name: string) => {
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
  };
  const click = async (name: string) => {
    const button = page.getByRole("button", { name, exact: true });
    const before = await page.locator('input[name="version"]').first().inputValue();
    await button.click();
    await expect(page.locator('input[name="version"]').first()).toHaveValue(String(+before + 1), {
      timeout: 10000,
    });
  };
  return { tab, click };
}
test("owner provisions mock channels, changes voice, plays a consented announcement and handles a stale tab", async ({
  page,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(15000);
  await owner(page);
  await page.goto("/calls");
  await page.getByRole("link", { name: "Test call studio" }).click();
  const { tab, click } = controls(page);
  await page.getByRole("button", { name: "Activate or renew" }).click();
  await expect(page.getByText("Carrier verification required.")).toBeVisible();
  const stale = await page.context().newPage();
  await stale.goto("/calls/studio");
  await click("Add trial credits");
  await stale.getByRole("button", { name: "Add trial credits" }).click();
  await expect(stale.getByText(/Stale form/)).toBeVisible();
  await stale.close();
  await click("Apply carrier decision");
  await click("Apply carrier decision");
  await click("Activate or renew");
  await expect(page.getByText("3702 credits", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Voice", exact: true }).selectOption("warm");
  await page.getByRole("combobox", { name: "Tier", exact: true }).selectOption("plus");
  await click("Save voice and message");
  await tab("Broadcasts");
  await click("Import contacts");
  await click("Advance clock");
  await click("Start next session");
  await expect(page.getByText(/demo-1 · sales · warm · plus/)).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(window.speechSynthesis, "speak", {
      value: (line: SpeechSynthesisUtterance) => {
        document.body.dataset.broadcast = line.text;
        line.onend?.(new Event("end") as SpeechSynthesisEvent);
      },
    });
  });
  await click("Play announcement");
  await expect(page.locator("body")).toHaveAttribute("data-broadcast", "The clinic opens at nine tomorrow.");
  await expect(page.getByText("#1 · demo-1 · answered · 2 credits", { exact: true })).toBeVisible();
  await expect(page.getByText(/demo-3 · excluded/)).toBeVisible();
  await click("Start next session");
  await click("Play offline sample");
  await expect(page.getByText("#2 · demo-2 · answered · 2 credits", { exact: true })).toBeVisible();
  await tab("Test connections");
  await page.getByLabel("Permission for this test destination").check();
  await click("Send to mock receiver");
  await expect(page.locator("pre")).toContainText('"status":"delivered"');
  await tab("Caller memory");
  await page.getByLabel("Fictional value").fill("Design");
  await page.getByLabel("The fictional caller agreed").check();
  await click("Save field");
  await page.reload();
  await expect(page.getByText(/sales\/demo-1 · course · Design/)).toBeVisible();
  await click("Forget");
  await page.reload();
  await expect(page.getByText(/sales\/demo-1 · course · Design/)).toHaveCount(0);
  await page.getByLabel("The caller authorized this channel link").check();
  await click("Continue conversation");
  await page.reload();
  await page.getByText("demo-1 · chat → voice").click();
  await expect(page.getByText("chat · I need a quote.")).toBeVisible();
  await expect(page.getByText("voice · Please send details")).toBeVisible();
  await tab("Routing");
  await click("Open test case");
  await click("Hand off");
  await expect(page.getByText(/sales → support · case-1/)).toBeVisible();
  await click("Test transfer");
  await expect(page.getByText(/sales → support → staff · case-1/)).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  for (const name of ["Plan & voice", "Broadcasts", "Routing", "Test connections", "Test recordings"]) {
    await tab(name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(
      true,
    );
  }
});
test("records private fixture with consent, audits WAV and expires it", async ({ page }) => {
  test.setTimeout(120000);
  await owner(page);
  await page.goto("/calls/studio?tab=recording");
  const { click } = controls(page);
  const disclose = async () => {
    await page.getByLabel("Recording notice delivered").check();
    await click("Save notice delivery");
  };
  await expect(page.getByRole("button", { name: "Create test recording" })).toHaveCount(0);
  await disclose();
  await click("Decline recording");
  await expect(page.getByRole("button", { name: "Download WAV" })).toHaveCount(0);
  await disclose();
  await page.getByLabel("Consent received for this fixture").check();
  await click("Create test recording");
  await click("Withdraw permission and remove audio");
  await expect(page.getByRole("button", { name: "Download WAV" })).toHaveCount(0);
  await expect(page.getByText(/· withdrawn$/)).toBeVisible();
  await disclose();
  await page.getByLabel("Consent received for this fixture").check();
  await click("Create test recording");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download WAV" }).click();
  const wav = await readFile(await (await download).path());
  expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
  expect(wav.length).toBe(96044);
  await page.reload();
  await expect(page.getByText(/Owner downloaded recording/).first()).toBeVisible();
  await page.getByLabel("Advance by seconds").fill("7776000");
  await click("Advance clock");
  await expect(page.getByRole("button", { name: "Download WAV" })).toHaveCount(0);
  await expect(page.getByText(/· expired$/)).toBeVisible();
  await page.getByLabel("Enable synthetic video").check();
  await expect(page.locator("video")).toHaveCount(0);
  await page.getByLabel("Assign one test video slot").check();
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(480);
  const draft = page.getByLabel("Test message", { exact: true });
  await draft.fill("Typed");
  await page.evaluate(() => {
    Object.defineProperty(window, "SpeechRecognition", {
      value: class {
        onresult?: (e: unknown) => void;
        onend?: () => void;
        start() {
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: "and dictated" } }],
          });
          this.onend?.();
        }
      },
    });
    Object.defineProperty(window.speechSynthesis, "speak", {
      value: (line: SpeechSynthesisUtterance) => {
        document.body.dataset.readout = line.text;
        line.onend?.(new Event("end") as SpeechSynthesisEvent);
      },
    });
  });
  await page.getByLabel("Assign one test video slot").uncheck();
  await expect(draft).toHaveValue("Typed");
  await page.getByRole("button", { name: "Dictate message" }).click();
  await expect(draft).toHaveValue("Typed and dictated");
  await page.getByRole("button", { name: "Send local test" }).click();
  await page.getByRole("button", { name: "Read reply aloud" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-readout", "Typed and dictated");
  await expect(page.getByText("Local echo · Typed and dictated")).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
});
