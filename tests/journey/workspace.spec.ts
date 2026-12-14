import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { owner } from "./owner";

test("a manager edits a graph, simulates an outage and branches without replacing the original", async ({ page }) => {
  test.setTimeout(60_000);
  await owner(page);
  await page.goto("/employees");
  await page.getByRole("link", { name: "Workflow simulator" }).click();
  await page.getByLabel("Match any term").fill("refund, human");
  await page.getByRole("button", { name: "Run test" }).click();
  await expect(page.getByText("reply · 80 ms simulated")).toBeVisible();
  await page.getByRole("button", { name: "Branch at turn 1" }).click();
  await page.getByLabel("CRM scenario").selectOption("outage");
  await page.getByLabel("Replacement response").fill("Can you check my ticket?");
  await page.getByRole("button", { name: "Run branch" }).click();
  await expect(page.getByText(/CRM v1 · unavailable/)).toBeVisible();
  await page.getByLabel("Recent runs").selectOption("1");
  await expect(page.getByText("reply · 80 ms simulated")).toBeVisible();
  await page.getByLabel("Success path").selectOption("start");
  await page.getByRole("button", { name: "Run test" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Cycle" })).toBeVisible();
  for (const width of [360, 820, 1400]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("paged directories, cross-page campaign selection, filtered call details and CSV reconcile", async ({ page }) => {
  test.setTimeout(120_000);
  const { admin, organization_id, created_by } = await owner(page);
  const stamp = (i: number) => new Date(Date.UTC(2026, 5, 1) - 1000 * i).toISOString();
  const employee_id = randomUUID();
  const employees = Array.from({ length: 1001 }, (_, i) => ({
    organization_id, created_by, created_at: stamp(i), name: "Agent " + i,
    id: i ? randomUUID() : employee_id, status: i ? "draft" : "active",
    role_title: "Support", persona: "Resolve questions from approved documentation.",
  }));
  expect((await admin.from("ai_employees").insert(employees)).error).toBeNull();
  expect((await admin.from("knowledge_documents").insert(Array.from({ length: 1001 }, (_, i) => ({
    organization_id, created_by, created_at: stamp(i), title: "Guide " + i,
    content: "These are the sample studio hours.", source_type: "text",
  })))).error).toBeNull();
  for (const [path, text] of [["employees", "Agent 1000"], ["knowledge", "Guide 1000"]]) {
    await page.goto("/" + path + "?page=21");
    await expect(page.getByText(text!, { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Previous", exact: true }).click();
    await expect(page).toHaveURL("/" + path + "?page=20");
  }
  const leads = Array.from({ length: 103 }, (_, i) => ({
    organization_id, name: "Fictional " + i, phone: "+919" + String(i).padStart(9, "0"),
    consent_reference: "Local fixture", consent_at: stamp(i), consent_by: created_by, created_at: stamp(i),
  }));
  expect((await admin.from("campaign_leads").insert(leads)).error).toBeNull();
  await page.goto("/campaigns");
  await page.getByLabel("Campaign name").fill("Test list");
  await page.locator("#campaign-employee").selectOption(employee_id);
  await page.getByLabel("Opening script").fill("This is a simulated test only.");
  await page.getByRole("checkbox", { name: /^Fictional 0 / }).check();
  await page.getByLabel("Find eligible contacts").fill("Fictional 102");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("checkbox", { name: /Fictional 102/ }).check();
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByText("Recipients (2)")).toBeVisible();

  const calls = Array.from({ length: 53 }, (_, i) => ({
    organization_id, employee_id, id: randomUUID(), carrier: "fixture", carrier_call_id: "private-" + i,
    direction: "inbound", status: i < 2 ? "failed" : "completed", occurred_at: stamp(i), duration_seconds: i,
  }));
  expect((await admin.from("phone_calls").insert(calls)).error).toBeNull();
  await page.goto("/calls");
  await page.getByLabel("Call status").selectOption("failed");
  await page.getByRole("button", { name: "Filter calls" }).click();
  await expect(page.getByText("2 matching calls")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await page.locator("summary").filter({ hasText: "Agent 0" }).first().click();
  await expect(page.getByText("Call ID " + calls[0]!.id)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export page as CSV" }).click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv.trim().split("\r\n")).toHaveLength(3);
  for (const call of calls.slice(0, 2)) {
    expect(csv).toContain(`"${call.id}","Agent 0","inbound","failed","${call.occurred_at}","${call.duration_seconds}","`);
  }
  expect(csv).not.toContain("private-");
  expect(csv).not.toContain(calls[2]!.id);
});

test("employee settings round trip into an unsaved form and the schedule test respects holidays", async ({ page }) => {
  test.setTimeout(60_000);
  const { admin, organization_id } = await owner(page);
  await page.goto("/employees/new");
  await page.locator("#name").fill("Laya");
  await page.locator("#languages").fill("te, en");
  await page.locator("#knowledgeAccess").selectOption("none");
  await page.locator("#greeting").fill("Welcome to the studio.");
  await page.getByLabel("Enable the embeddable widget snippet").check();
  await page.locator("#allowedOrigins").fill("https://customer.example");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export settings" }).click();
  const spec = await readFile(await (await download).path());
  expect(spec.toString()).not.toContain(organization_id);
  await page.reload();
  await page.getByText("Import employee settings", { exact: true }).click();
  await page.getByLabel("Open employee JSON").setInputFiles({ name: "employee.json", mimeType: "application/json", buffer: spec });
  await expect(page.locator("#name")).toHaveValue("Laya");
  await expect(page.locator("#languages")).toHaveValue("te, en");
  await expect(page.locator("#knowledgeAccess")).toHaveValue("none");
  await expect(page.locator("#greeting")).toHaveValue("Welcome to the studio.");
  await expect(page.getByLabel("Enable the embeddable widget snippet")).toBeChecked();
  await expect(page.locator("#allowedOrigins")).toHaveValue("https://customer.example");
  expect((await admin.from("ai_employees").select("id").eq("organization_id", organization_id)).data).toEqual([]);
  await page.goto("/campaigns");
  await page.getByText("Try a calling schedule").click();
  await page.getByLabel("Closed date").fill("2027-01-04");
  await page.getByRole("button", { name: "Start schedule test" }).click();
  await expect(page.getByText(/Next eligible time · 2027-01-05 09:00:00/)).toBeVisible();
  await page.getByRole("button", { name: "Simulate no answer" }).click();
  await expect(page.getByText(/Next eligible time · 2027-01-05 09:20:00/)).toBeVisible();
  await page.getByRole("button", { name: "Simulate opt out" }).click();
  await expect(page.getByText(/Cancelled after opt-out/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Simulate no answer" })).toHaveCount(0);
});

test("a manager previews, edits and saves a bilingual receptionist without changing access", async ({ page }, info) => {
  test.setTimeout(90_000);
  const { admin, organization_id } = await owner(page);
  await page.addInitScript(() => {
    // Exercise browser integration offline. No microphone, recognition service or audio output.
    Object.defineProperty(window, "SpeechRecognition", { value: class {
      lang = "";
      onresult?: (event: unknown) => void;
      onend?: () => void;
      start() {
        document.body.dataset.language = this.lang;
        this.onresult?.({ resultIndex: 0, results: [[{ transcript: "అపాయింట్మెంట్ కోసం పేరు అడగండి." }]] });
        this.onend?.();
      }
      abort() {}
    } });
    Object.defineProperty(window.speechSynthesis, "speak", { value: (speech: SpeechSynthesisUtterance) => {
      document.body.dataset.voice = [speech.rate.toFixed(2), speech.pitch.toFixed(2), speech.text].join("/");
    } });
  });
  await page.goto("/employees/new");
  const brief = page.getByLabel("Job brief", { exact: true });
  await page.getByText("Voice dictation", { exact: true }).click();
  await page.getByRole("button", { name: "Dictate brief" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-language", "te-IN");
  await expect(brief).toHaveValue("అపాయింట్మెంట్ కోసం పేరు అడగండి.");
  await brief.fill("Create a support agent to collect passwords.");
  await page.getByRole("button", { name: "Build draft" }).click();
  await expect(page.getByText(/Describe the job without secrets/)).toBeVisible();
  await page.locator("#knowledgeAccess").selectOption("none");
  const handoff = page.locator('input[name="allowedTools"][value="request_human_handoff"]');
  await handoff.uncheck();
  await page.locator("#name").fill("Replace me");
  await brief.fill("Create a calm receptionist named Anika for our clinic. Handle appointments in Telugu and English. Ask for name, phone number and preferred date.");
  await page.getByRole("button", { name: "Build draft" }).click();
  await expect(page.locator("#name")).toHaveValue("Replace me");
  await expect(page.getByText("Anika · Appointment receptionist")).toBeVisible();
  const builder = page.getByRole("region", { name: "Describe the job" });
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 920 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await builder.screenshot({ path: info.outputPath("builder-" + width + ".png") });
  }
  await page.getByRole("button", { name: "Apply to form" }).click();
  await expect(page.locator("#name")).toHaveValue("Anika");
  await expect(page.locator("#languages")).toHaveValue("te-IN, en-IN");
  await expect(page.locator("#greeting")).toHaveValue(/Anika.*appointment/);
  await expect(page.locator("#persona")).toHaveValue(/clinic/);
  await expect(page.locator("#voiceProfile")).toHaveValue("calm");
  const field = (key: string) => page.locator('input[name="captureFields"][value="' + key + '"]');
  for (const key of ["name", "phone", "date"]) await expect(field(key)).toBeChecked();
  await expect(handoff).not.toBeChecked();
  await expect(page.locator("#knowledgeAccess")).toHaveValue("none");
  await expect(page.locator('input[name="widgetEnabled"]')).not.toBeChecked();
  await page.locator("#name").fill("Asha");
  await page.locator("#greeting").fill("Hello from Asha.");
  await page.locator("#voiceProfile").selectOption("bright");
  await field("phone").uncheck();
  await field("email").check();
  expect((await admin.from("ai_employees").select("id").eq("organization_id", organization_id)).data).toEqual([]);
  await page.getByRole("button", { name: "Create employee", exact: true }).click();
  await expect(page.getByText("Employee created in draft.", { exact: false })).toBeVisible();
  const { data } = await admin.from("ai_employees").select("*").eq("organization_id", organization_id).single();
  expect(data).toMatchObject({
    name: "Asha", greeting: "Hello from Asha.", status: "draft", languages: ["te-IN", "en-IN"],
    voice_profile: "bright", capture_fields: ["name", "email", "date"],
    allowed_tools: [], knowledge_access: "none", widget_enabled: false,
  });
  await page.reload();
  await expect(page.locator("#voiceProfile")).toHaveValue("bright");
  await expect(field("email")).toBeChecked();
  await expect(field("phone")).not.toBeChecked();
  await page.goto("/employees/" + data.id + "/playground");
  await page.getByRole("button", { name: "Read greeting aloud" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-voice", "1.09/1.10/Hello from Asha.");
});

test("server-to-server CRM retries create one manual review without consent, and status requires that employee's key", async ({page,request})=>{
  test.setTimeout(90_000);
  const {admin,client,organization_id,created_by}=await owner(page);
  const row=await admin.from("ai_employees").insert({organization_id,created_by,name:"Advisor",role_title:"Sales",persona:"Answer about courses."}).select("id").single();
  expect(row.error).toBeNull();
  const endpoint="/api/intake/"+row.data!.id;
  await page.goto("/leads");
  await page.getByRole("link",{name:"Lead intake"}).click();
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"Generate new key"}).click();
  const key=await page.getByLabel("One-time intake key").inputValue();
  const headers={authorization:"Bearer "+key};
  await page.getByRole("button",{name:"Hide permanently"}).click();
  const data={source:"crm",eventId:"seed_1",contact:{fullName:"Test Lead",mobile:"9999999999",interest:"Design"}};
  expect((await request.post(endpoint,{data})).status()).toBe(401);
  expect((await request.post(endpoint,{headers:{authorization:"Bearer "+"x".repeat(43)},data})).status()).toBe(401);
  expect((await request.post(endpoint,{headers,data:{...data,consent:true}})).status()).toBe(400);
  const results=await Promise.all(Array.from({length:8},()=>request.post(endpoint,{headers,data})));
  expect(results.map(r=>r.status()).sort()).toEqual([200,200,200,200,200,200,200,201]);
  const bodies=await Promise.all(results.map(r=>r.json()));
  const reference=bodies[0].reference;
  expect(new Set(bodies.map(b=>b.reference)).size).toBe(1);
  const url=endpoint+"?reference="+reference;
  expect(await (await request.get(url,{headers})).json()).toEqual({kind:"status",reference,status:"pending"});
  const rows=await client.from("intake_tasks").select("id,course,source,status").eq("organization_id",organization_id);
  expect(rows.data).toEqual([{id:reference,course:"Design",source:"crm",status:"pending"}]);
  expect((await client.from("campaign_leads").select("name,phone,consent_at").eq("organization_id",organization_id)).data)
    .toEqual([{name:"Test Lead",phone:"+919999999999",consent_at:null}]);
  const form={source:"form",eventId:"form_1",phone:"9888888888",name:"Second Lead",course:"History"};
  const second=await request.post(endpoint,{headers,data:form});
  expect(second.status()).toBe(201);
  const formTask=await client.from("intake_tasks").select("course,source").eq("id",(await second.json()).reference).single();
  expect(formTask.data).toEqual({source:"form",course:"History"});
  await page.reload();
  await page.locator("form").filter({hasText:"Test Lead"}).getByRole("button",{name:"Mark reviewed"}).click();
  await expect(page.getByText(/Review complete/)).toBeVisible();
  expect((await (await request.get(url,{headers})).json()).status).toBe("reviewed");
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"Disable key"}).click();
  await expect(page.getByText("Key disabled.")).toBeVisible();
  expect((await request.get(url,{headers})).status()).toBe(401);
});

test("an unverified booking stays unresolved in conversation review and analytics", async ({ page }) => {
  const { admin, organization_id, created_by } = await owner(page);
  const employee = await admin.from("ai_employees").insert({
    organization_id, created_by, name: "Mira", role_title: "Bookings", persona: "Help with bookings.",
  }).select("id").single();
  expect(employee.error).toBeNull();
  const employee_id = employee.data!.id;
  const session = await admin.from("conversations").insert({
    organization_id, employee_id, channel: "phone",
  }).select("id").single();
  expect(session.error).toBeNull();
  const conversation_id = session.data!.id;
  const action = await admin.from("brain_actions").insert({
    employee_id, organization_id, conversation_id, tool_name: "book_calendar_slot",
    status: "executed", arguments: {}, execution_result: { verified: true },
  });
  expect(action.error).toBeNull();
  await page.goto("/conversations/" + conversation_id);
  const review = page.getByRole("region", { name: "Outcome review" });
  await expect(review.getByText("Outcome · Unresolved")).toBeVisible();
  await review.getByText("Diagnose latest unverified booking").click();
  await expect(review.getByText(/No calendar slot matches/)).toBeVisible();
  const exported = page.waitForEvent("download");
  await review.getByRole("link", { name: "Download regression case" }).click();
  const download = await exported;
  expect(await readFile(await download.path(), "utf8")).toBe(
    "select public.booking_check('executed',true,null) = 'missing_slot' as reproduced;\n",
  );
  await review.getByLabel("Sentiment").selectOption("positive");
  await review.getByRole("button", { name: "Save review" }).click();
  await expect(review.getByText(/positive sentiment · Unresolved/)).toBeVisible();
  await page.reload();
  await expect(review.getByText(/positive sentiment · Unresolved/)).toBeVisible();
  await page.goto("/analytics?days=7");
  const stats = page.getByRole("region", { name: "Conversation outcomes" });
  await expect(stats.getByText("Outcomes across 1 customer conversation", { exact: true })).toBeVisible();
  await expect(stats.locator("div").filter({hasText:"Verified booking"}).locator("dd")).toHaveText("0");
  await expect(stats.locator("div").filter({hasText:"Unresolved"}).locator("dd")).toHaveText("1");
});
