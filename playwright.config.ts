import { defineConfig } from "@playwright/test";

const origin = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./tests/browser",
  use: {
    baseURL: origin,
    browserName: "chromium",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 4173",
    url: origin + "/api/widget",
    reuseExistingServer: false,
  },
});
