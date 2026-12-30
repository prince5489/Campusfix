import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 90000,
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3000",
    channel: process.env.BROWSER_CHANNEL,
    actionTimeout: 12000,
  },
});
