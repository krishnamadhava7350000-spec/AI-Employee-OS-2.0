import { test, expect } from "@playwright/test";
import { owner } from "./owner";

test("links file fingerprints to reviewed facts without uploading source media", async ({ page }) => {
  test.setTimeout(90000);
  const { client, organization_id } = await owner(page);
  const image = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 100;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 480, 100);
    ctx.fillStyle = "black";
    ctx.font = "24px sans-serif";
    ctx.fillText("Orchid hours are ten until noon.", 12, 50);
    return c.toDataURL().split(",")[1]!;
  });
  const inputs = [
    {
      kind: "image",
      mimeType: "image/png",
      name: "test.png",
      buffer: Buffer.from(image, "base64"),
      line: "Orchid hours are ten until noon.",
    },
    {
      kind: "voice",
      mimeType: "audio/wav",
      name: "test.wav",
      buffer: tone(),
      line: "The test line contains two tones.",
    },
    {
      kind: "website",
      mimeType: "text/html",
      name: "test.html",
      buffer: Buffer.from("<script>window.executed=true</script><p>Maple is open.</p>"),
      line: "Maple is open.",
    },
  ];
  for (const { kind, line, ...file } of inputs) {
    await page.goto("/knowledge/facts");
    await page.getByRole("combobox", { name: "Source type" }).selectOption(kind);
    await page.getByLabel("Local source").setInputFiles(file);
    await expect(page.getByText(/Fingerprint ·/)).toBeVisible();
    if (kind === "website") await expect(page.locator("#facts")).toHaveValue(line);
    else {
      if (kind === "image") await expect(page.getByLabel("Review image")).toBeVisible();
      if (kind === "voice")
        await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => a.duration)).toBe(3);
      await page.locator("#facts").fill(line);
    }
    await page.getByRole("button", { name: "Submit for review" }).click();
    const article = page.getByRole("article").filter({ hasText: line });
    await expect(article).toContainText(kind + " ·");
    await article.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(article).toContainText("approved");
  }
  const rows = await client
    .from("reviewed_facts")
    .select("status,source_kind,source_digest")
    .eq("organization_id", organization_id);
  expect(rows.data?.length).toBe(3);
  expect(rows.data?.every((r) => r.status === "approved" && r.source_digest.length === 64)).toBe(true);
});
function tone() {
  const sampleRate = 8000;
  const wave = Buffer.alloc(44 + sampleRate * 6);
  wave.write("RIFF");
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write("WAVEfmt ", 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(sampleRate, 24);
  wave.writeUInt32LE(sampleRate * 2, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write("data", 36);
  wave.writeUInt32LE(wave.length - 44, 40);
  for (let n = 0; n < sampleRate * 3; n++)
    wave.writeInt16LE(
      Math.round(8000 * Math.sin((2 * Math.PI * (n < sampleRate ? 440 : 660) * n) / sampleRate)),
      44 + 2 * n,
    );
  return wave;
}
