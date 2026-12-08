import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

const employee = "b14daa4c-55f4-49a0-ae86-e113dfb46d88";
let customerSite: Server;

test.afterEach(async () => {
  if (customerSite?.listening) {
    customerSite.closeAllConnections();
    await new Promise<void>((resolve) => customerSite.close(() => resolve()));
  }
});

for (const placement of ["head", "body"] as const) {
  test(`customer can open the widget installed in the ${placement}`, async ({ page, baseURL }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const script = (id: string) =>
      `<script ${placement === "body" ? "async" : ""} src="${baseURL}/api/widget" data-employee="${id}"></script>`;
    // Head scripts run before the body exists. An incomplete snippet and a duplicate
    // must still leave one working launcher on a customer's page.
    const snippets = script("") + script(employee) + script(employee);
    const html = `<!doctype html><html><head>${placement === "head" ? snippets : ""}</head>
      <body><h1>Customer site</h1>${placement === "body" ? snippets : ""}</body></html>`;
    customerSite = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/html" }).end(html);
    });
    customerSite.listen(0, "127.0.0.1");
    await once(customerSite, "listening");
    const { port } = customerSite.address() as AddressInfo;

    let loads = 0;
    await page.route(`${baseURL}/embed/${employee}`, (route) => {
      loads++;
      return route.fulfill({ contentType: "text/html", body: '<label>Message<input></label>' });
    });
    await page.goto(`http://127.0.0.1:${port}/customer`);
    const button = page.getByRole("button", { name: "Open chat" });
    await expect(button).toHaveCount(1);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    expect(loads).toBe(0);
    await button.focus();
    await page.keyboard.press("Enter");
    const message = page.frameLocator('iframe[title="AI assistant"]').getByLabel("Message");
    await message.fill("My question");
    const close = page.getByRole("button", { name: "Close chat" });
    await expect(close).toHaveAttribute("aria-expanded", "true");
    await close.click();
    await expect(message).toBeHidden();
    await button.click();
    await expect(message).toHaveValue("My question");
    expect(loads).toBe(1);
    expect(errors).toEqual([]);
  });
}
