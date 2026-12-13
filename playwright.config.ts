import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: process.env.TEST_CUSTOMER_JOURNEY === "1" ? "./tests/journey" : "./tests/browser",
  use: {
    baseURL: origin,
    browserName: "chromium",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
  },
  webServer: {
    command: "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 4173",
    url: origin + "/api/widget",
    reuseExistingServer: false,
  },
});
