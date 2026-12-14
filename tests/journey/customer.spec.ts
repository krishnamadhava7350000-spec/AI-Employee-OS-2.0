import { owner } from "./owner";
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
    const prompt = body.messages[0].content as string;
    const query = body.messages.at(-1).content as string;
    const responseText = query === "Which profile?"
      ? (prompt.includes("You are VersionB,") ? "Profile B" : "Profile A")
      : query.includes("Larkspur") ? (prompt.includes(rare) ? rare : prompt.includes("obsolete basement") ? "obsolete basement" : "No verified fact.")
      : raw.includes(answer) ? answer : "I need approved hours.";
    const message = wantsHandoff
      ? { role: "assistant", content: "", tool_calls: [{
          id: "follow-up", type: "function",
          function: { name: "request_human_handoff", arguments: JSON.stringify({ reason }) },
        }] }
      : { role: "assistant", content: responseText };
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
    await visitor.addInitScript(()=>{
      class Denied {
        onerror?:()=>void;
        start(){this.onerror?.()}
        abort(){}
      }
      Object.defineProperty(window,"SpeechRecognition",{value:Denied,configurable:true});
    });
    await visitor.goto(allowed);
    await visitor.getByRole("button", { name: "Open chat" }).click();
    const frame = visitor.frameLocator("iframe");
    const input = frame.locator("textarea");
    await frame.getByRole("button",{name:"Dictate message"}).click();
    await expect(frame.getByText("Microphone unavailable. You can still type.")).toBeVisible();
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

const rare = "The Larkspur locker is on floor seven.";
test("manager stages, compares, promotes and rolls back profiles while ongoing sessions keep their greetings",async ({page,baseURL})=>{
  test.setTimeout(120_000);
  const provider=inference();
  try {
    await listen(provider,4191);
    const { admin, organization_id }=await owner(page);
    await page.goto("/employees/new");
    await page.locator("#name").fill("VersionA");
    await page.getByRole("button",{name:"Create employee",exact:true}).click();
    await expect(page.getByText("Employee created in draft.",{exact:false})).toBeVisible();
    const {data}=await admin.from("ai_employees").select("id").eq("organization_id",organization_id).single();
    const path="/employees/"+data!.id;
    const turn=async (expected:string, conversationId?:string, revision?:number)=>{
      const response=await page.request.post("/api"+path+"/chat",{headers:{origin:baseURL!}, data:{message:"Which profile?",conversationId,revision}});
      expect(response.status()).toBe(200);
      const result=await response.json();
      expect(result.reply.text).toBe(expected);
      return result.conversationId as string;
    };
    const first=await turn("Profile A");
    await page.locator("#name").fill("VersionB");
    await page.locator("#greeting").fill("Testing the second version.");
    await page.getByRole("button",{name:"Stage profile for testing"}).click();
    await expect(page).toHaveURL(path+"/playground?revision=2");
    await expect(page.getByText(/Private preview of version 2/)).toBeVisible();
    await turn("Profile A");
    await turn("Profile B",undefined,2);
    await page.goto(path);
    const change=async (version:number,verb:string,expected:string) => {
      await page.locator("summary").filter({hasText:"v"+version+" ·"}).click();
      page.once("dialog",dialog=>dialog.accept());
      await page.getByRole("button",{name:verb+" v"+version,exact:true}).click();
      await expect(page.locator("#name")).toHaveValue(expected);
    };
    await change(2,"Promote","VersionB");
    const second=await turn("Profile B");
    await turn("Profile A",first);
    await change(1,"Restore","VersionA");
    await turn("Profile A");
    await turn("Profile B",second);
    await turn("Profile A",first);
    await page.goto(path+"/playground?practice=outbound");
    await page.getByLabel("Lead name").fill("Sita");
    await page.getByLabel("Course",{exact:true}).fill("Design");
    await page.getByRole("button",{name:"Test introduction"}).click();
    await expect(page.getByText(/Hello Sita,.*about the Design course/)).toBeVisible({timeout:12000});
    await page.getByLabel("Lead name").fill("");
    await page.getByLabel("Course",{exact:true}).fill("");
    await page.getByRole("button",{name:"Test introduction"}).click();
    await expect(page.getByText(/Hello,.*about our courses/)).toBeVisible({timeout:12000});
  } finally { provider.closeAllConnections();provider.close(); }
});

test("an approved fact answers from 500 items and a rejected or withdrawn fact never reaches the model",async ({page,baseURL})=>{
  test.setTimeout(90_000);
  const provider=inference();
  try {
    await listen(provider,4191);
    const {admin,client,organization_id,created_by}=await owner(page);
    const save=await admin.from("ai_employees").insert({organization_id,created_by,name:"Library",role_title:"Assistant",persona:"Answer from the library."}).select("id").single();
    expect(save.error).toBeNull();
    const ask=async (expected:string)=>{
      const response=await page.request.post("/api/employees/"+save.data!.id+"/chat",{headers:{origin:baseURL!},data:{message:"Where is the Larkspur locker?"}});
      expect(response.status()).toBe(200);
      const {reply}=await response.json();
      expect(reply.text).toBe(expected);
      expect(reply.citations).toEqual(expected===rare?[{title:"Approved fact"}]:[]);
    };
    await page.goto("/knowledge");
    await page.getByRole("link",{name:"Review facts"}).click();
    await page.locator("#facts").fill(rare+"\nThe Larkspur locker is in the obsolete basement.");
    await page.getByRole("button",{name:"Submit for review"}).click();
    await expect(page.getByText("2 pending")).toBeVisible();
    await ask("No verified fact.");
    await page.getByRole("article").filter({hasText:"obsolete basement"}).getByText("Reject",{exact:true}).click();
    await expect(page.getByText("1 pending")).toBeVisible();
    await page.getByRole("button",{name:"Approve",exact:true}).click();
    await expect(page.getByText("0 pending")).toBeVisible();
    const batch=await client.rpc("propose_facts",{p_org:organization_id,p_items:Array.from({length:499},(_,i)=>"Service manual "+i)});
    expect(batch.error).toBeNull();
    // Seeding the remaining approvals uses a disposable DB manager through the same RPC.
    const ids=batch.data as string[];
    for(let i=0;i<ids.length;i+=12) {
      const replies=await Promise.all(ids.slice(i,i+12).map(p_id=>client.rpc("review_fact",{p_org:organization_id,p_id,p_approve:true})));
      expect(replies.every(x=>!x.error)).toBe(true);
    }
    const count=await client.from("reviewed_facts").select("id",{count:"exact",head:true}).eq("organization_id",organization_id).eq("status","approved");
    expect(count.count).toBe(500);
    await ask(rare);
    await page.getByRole("button",{name:"Withdraw",exact:true}).click();
    await expect(page.getByText(/Fact excluded/)).toBeVisible();
    await ask("No verified fact.");
  } finally { provider.closeAllConnections();provider.close(); }
});


test("public chat tokens stay bound to the issuing workspace and employee",async({page,request,baseURL})=>{
 const {admin,client,organization_id,created_by}=await owner(page);
 const other=await client.rpc("create_organization",{p_name:"Second",p_slug:"extra-"+randomUUID()});
 expect(other.error).toBeNull();
 const save=await admin.from("ai_employees").insert([organization_id,other.data].map(org=>({
   organization_id:org,created_by,name:"Reception",role_title:"Team",persona:"Help with enquiries.",
 }))).select("public_id,id");
 expect(save.error).toBeNull();
 const enabled=await admin.from("ai_employees").update({status:"active"}).in("id",save.data!.map(row=>row.id));
 expect(enabled.error).toBeNull();
 const roots=save.data!.map(row=>"/api/public/employees/"+row.public_id);
 const response=await request.post(roots[0]+"/session",{headers:{origin:baseURL!}});
 expect(response.ok()).toBe(true);
 const token=(await response.json()).sessionToken;
 expect(typeof token).toBe("string");
 const refused=await request.post(roots[1]+"/chat",{headers:{origin:baseURL!,"x-chat-session":token},data:{message:"Hello",turnId:randomUUID()}});
 expect(refused.status()).toBe(401);
});
