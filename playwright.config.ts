import { defineConfig, devices } from "@playwright/test";
import { randomBytes } from "node:crypto";

const secret = randomBytes(32).toString("base64url");
const dashboard = "http://127.0.0.1:4310";
const engine = "http://127.0.0.1:4311";
const env = {
  DASHBOARD_PROXY_SECRET: secret,
  DASHBOARD_URL: dashboard,
  ENGINE_PUBLIC_URL: engine,
};
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: dashboard,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node --import tsx tests/support/browser-server.ts",
      url: engine + "/health/live",
      env,
      timeout: 30_000,
    },
    {
      command:
        "pnpm --filter @alsaf/dashboard start --hostname 127.0.0.1 --port 4310",
      url: dashboard,
      env,
      timeout: 60_000,
    },
  ],
});
