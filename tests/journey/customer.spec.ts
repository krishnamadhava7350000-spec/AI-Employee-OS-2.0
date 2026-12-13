import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const answer = "The studio opens at ten on Tuesday.";
const reason = "Please arrange a studio visit with a person.";
const handoff = "Can I speak with a person about a studio visit?";

async function listen(server: Server, port = 0) {
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + (server.address() as AddressInfo).port;
}

// Only inference is synthetic. Generate an answer only if the application supplied the fact.
function inference() {
  return createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    response.setHeader("content-type", "application/json");
    if (request.url === "/v1/embeddings") {
      const data = body.input.map((_: string, index: number) => ({
        index, embedding: [1, ...Array(1535).fill(0)],
      }));
      response.end(JSON.stringify({ model: body.model, data }));
      return;
    }
    if (request.url !== "/v1/chat/completions") {
      response.writeHead(404).end();
      return;
    }

    const wantsHandoff = body.messages.at(-1).content === handoff;
    const message = wantsHandoff
      ? { role: "assistant", content: "", tool_calls: [{
          id: "follow-up", type: "function",
          function: { name: "request_human_handoff", arguments: JSON.stringify({ reason }) },
        }] }
      : { role: "assistant", content: raw.includes(answer) ? answer : "I need approved hours." };
    const choice = { finish_reason: wantsHandoff ? "tool_calls" : "stop", message };
    response.end(JSON.stringify({ model: body.model, choices: [choice] }));
  });
}

test("owner indexes a PDF and a permitted visitor gets a cited answer and verified follow-up", async ({
  page, browser, baseURL, request,
}) => {
  test.setTimeout(120_000);
  const url = "http://127.0.0.1:56321";
  expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toBe(url);
  expect(process.env.EXPLABS_BASE_URL).toBe("http://127.0.0.1:4191/v1");
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let publicId = "";
  const host = () => createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(`<!doctype html><script src="${baseURL}/api/widget" data-employee="${publicId}"></script>`);
  });
  const provider = inference();
  const customer = host();
  const other = host();
  try {
    await listen(provider, 4191);
    const allowed = await listen(customer);
    const denied = await listen(other);
    const health = await request.get("/api/health");
    expect(await health.json()).toMatchObject({ status: "ok", checks: { schema: "ready", knowledgeIndexing: "available" } });
    const email = randomUUID() + "@example.test";
    const password = randomUUID();
    const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    expect(user.error).toBeNull();
    await page.goto("/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("**/onboarding");
    await page.getByLabel("Organization name").fill("Tuesday Studio");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL("**/dashboard");

    const document = await browser.newPage();
    const limit = 5 * 1024 * 1024;
    for (const [title, size] of [
      ["Small guide", 0], ["Catalog", 1_736_274], ["Studio guide", limit], ["Oversized", limit + 1],
    ] as const) {
      const content = title === "Studio guide" ? answer : "This document covers visitor badges.";
      await document.setContent("<p>" + title + ". " + content + "</p>");
      const pdf = await document.pdf();
      // Whitespace before startxref leaves PDF object offsets intact.
      const offset = pdf.lastIndexOf("startxref");
      expect(offset).toBeGreaterThan(0);
      const buffer = size === 0 ? pdf : Buffer.concat([
        pdf.subarray(0, offset), Buffer.alloc(size - pdf.length, 32), pdf.subarray(offset),
      ]);
      await page.goto("/knowledge");
      await page.locator("#file").setInputFiles({ name: title + ".pdf", mimeType: "application/pdf", buffer });
      await page.getByRole("button", { name: "Upload and index" }).click();
      const notice = size > limit ? "Files must be 5 MB or smaller." : "Knowledge indexed and ready for retrieval.";
      await expect(page.getByText(notice)).toBeVisible({ timeout: 20_000 });
      const documents = await admin.from("knowledge_documents").select("status,size_bytes").eq("title", title);
      expect(documents.data).toEqual(size > limit ? [] : [{ status: "ready", size_bytes: buffer.length }]);
    }
    await document.close();

    await page.goto("/employees/new");
    await page.locator("#name").fill("Mira");
    await page.getByLabel("Enable the embeddable widget snippet").check();
    await page.locator("#allowedOrigins").fill(allowed);
    await page.getByRole("button", { name: "Create employee", exact: true }).click();
    await expect(page.getByText("Employee created in draft.", { exact: false })).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Activate", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    const employee = await admin.from("ai_employees").select("id, public_id").eq("created_by", user.data.user!.id).single();
    expect(employee.error).toBeNull();
    publicId = employee.data!.public_id;

    const visitor = await browser.newPage();
    await visitor.goto(allowed);
    await visitor.getByRole("button", { name: "Open chat" }).click();
    const frame = visitor.frameLocator("iframe");
    const input = frame.locator("textarea");
    await input.fill("When does the studio open on Tuesday?");
    await input.press("Enter");
    await expect(frame.getByText(answer, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(frame.getByText("Studio guide", { exact: false })).toBeVisible();
    await input.fill(handoff);
    await input.press("Enter");
    const confirm = frame.getByRole("button", { name: "Confirm", exact: true });
    await expect(confirm).toBeVisible();
    const pending = await admin.from("handoffs").select("id").eq("employee_id", employee.data!.id);
    expect(pending.data).toEqual([]);
    await confirm.click();
    await expect(frame.getByText(/follow-up request is recorded/i)).toBeVisible();
    await page.goto("/follow-ups");
    await expect(page.getByText(reason, { exact: true })).toHaveCount(1);
    const conversation = await admin.from("conversations").select("id,status")
      .eq("employee_id", employee.data!.id).single();
    expect(conversation.data?.status).toBe("handoff");
    await page.goto("/conversations/" + conversation.data!.id);
    await expect(page.getByText(answer, { exact: true }).first()).toBeVisible();

    const deniedByPolicy = visitor.waitForEvent("console", {
      predicate: (message) => message.text().includes("frame-ancestors"), timeout: 10_000,
    });
    await visitor.goto(denied);
    await visitor.getByRole("button", { name: "Open chat" }).click();
    await deniedByPolicy;
    await visitor.close();
    const session = await admin.from("employee_sessions").select("message_count").eq("employee_id", employee.data!.id).single();
    expect(session.data?.message_count).toBe(3);
    const logout = page.waitForResponse("**/auth/sign-out");
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    expect((await logout).status()).toBe(303);
    await expect(page).toHaveURL("/login?notice=signed_out");
    await page.goto("/dashboard");
    await expect(page).toHaveURL("/login?next=%2Fdashboard");
  } finally {
    for (const server of [provider, customer, other]) {
      if (server.listening) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  }
});

test("a same-browser recovery link changes the password and requires a new login", async ({ page, request }) => {
  const url = "http://127.0.0.1:56321";
  expect(process.env.NEXT_PUBLIC_SUPABASE_URL).toBe(url);
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const email = randomUUID() + "@example.test";
  const password = randomUUID();
  const user = await admin.auth.admin.createUser({ email, password: randomUUID(), email_confirm: true });
  expect(user.error).toBeNull();

  await page.goto("/forgot-password");
  await page.locator("#recovery-email").fill(email);
  await page.getByRole("button", { name: "Request recovery link" }).click();
  await expect(page).toHaveURL("/forgot-password?notice=sent");
  const inbox = "http://127.0.0.1:56324/api/v1";
  let id = "";
  await expect.poll(async () => {
    const response = await request.get(inbox + "/messages");
    const { messages } = await response.json();
    id = messages.find((message: { To: { Address: string }[] }) =>
      message.To.some((recipient) => recipient.Address === email))?.ID;
    return Boolean(id);
  }, { timeout: 10_000 }).toBe(true);
  const mail = await (await request.get(inbox + "/message/" + id)).json();
  const link = mail.HTML.match(/href="([^"]+)"/i)?.[1]?.replaceAll("&amp;", "&");
  expect(Boolean(link)).toBe(true);
  const verify = new URL(link);
  expect(verify.origin + verify.pathname).toBe(url + "/auth/v1/verify");
  await page.goto(link);
  await expect(page).toHaveURL("/reset-password");
  await page.locator("#new-password").fill(password);
  await page.locator("#repeat-password").fill(password);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page).toHaveURL("/login?notice=password_updated");
  await page.goto("/dashboard");
  await expect(page).toHaveURL("/login?next=%2Fdashboard");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/onboarding");
});
