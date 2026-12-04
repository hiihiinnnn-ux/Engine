import { defineConfig, devices } from "@playwright/test";
import { randomBytes } from "node:crypto";

const secret = randomBytes(32).toString("base64url");
const dashboard = "http://127.0.0.1:4310";
const env = {
  DASHBOARD_PROXY_SECRET: secret,
  DASHBOARD_URL: dashboard,
  ENGINE_PUBLIC_URL: dashboard,
};
const motionTests = "**/interactions.spec.ts";
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: dashboard,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    ...(process.env.ALSAF_BROWSER_MATRIX === "1"
      ? [
          {
            name: "desktop-chrome",
            testMatch: motionTests,
            use: {
              ...devices["Desktop Chrome"],
              ...(process.env.ALSAF_CHROME_EXECUTABLE
                ? {
                    launchOptions: {
                      executablePath: process.env.ALSAF_CHROME_EXECUTABLE,
                    },
                  }
                : { channel: "chrome" }),
            },
          },
          {
            name: "desktop-edge",
            testMatch: motionTests,
            use: { ...devices["Desktop Edge"], channel: "msedge" },
          },
          {
            name: "ios-webkit",
            testMatch: motionTests,
            use: devices["iPhone 13"],
          },
          {
            name: "android-chromium",
            testMatch: motionTests,
            use: devices["Pixel 7"],
          },
        ]
      : []),
  ],
  webServer: {
    command: "node --import tsx tests/support/browser-server.ts",
    url: dashboard + "/health/live",
    env,
    timeout: 60_000,
  },
});
