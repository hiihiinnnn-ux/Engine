import { expect, test, type Page } from "@playwright/test";
import {
  DEMO_PASSWORD,
  resetFixture,
  testEnvironment,
} from "../support/fixture";

test.beforeEach(async () => {
  testEnvironment();
  const { db } = await resetFixture();
  await db.$disconnect();
});

async function navigate(page: Page, section: string, mobile: boolean) {
  if (mobile)
    await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Control panel" })
    .getByRole("link", { name: section, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: section, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeVisible();
}

test("service limits work in both languages and keep developer views scoped", async ({
  page,
  isMobile,
}) => {
  const login = async (email: string) => {
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Sign out", exact: true }),
    ).toBeVisible();
  };
  const update = async (name: string) => {
    const reloaded = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/control/service-limits/sample") &&
        response.request().method() === "GET" &&
        response.ok(),
    );
    await page.getByRole("button", { name, exact: true }).click();
    await reloaded;
  };
  await page.goto("/");
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await login("admin@fixture.test");
  await navigate(page, "Mini applications", isMobile);
  await page
    .getByRole("button", { name: "Sync applications", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Alsaf Lab", exact: true }),
  ).toBeVisible();
  await navigate(page, "Service Limits", isMobile);
  await page.getByLabel("Application", { exact: true }).selectOption("sample");
  await expect(
    page.getByText("Unavailable", { exact: true }).first(),
  ).toBeVisible();
  const selected = page.getByRole("group", { name: "Selected limits" });
  await selected.getByLabel("PNG images", { exact: true }).check();
  const png = selected.getByLabel("PNG images", { exact: true });
  const doc = selected.getByLabel("TXT and text-based PDF", { exact: true });
  await doc.check();
  await update("Approve and save limits");
  await expect(png).toBeChecked();
  await expect(doc).toBeChecked();
  await png.uncheck();
  await doc.uncheck();
  await update("Save limits");
  await page
    .locator("summary")
    .filter({ hasText: /^Administrator limits and approvals$/ })
    .click();
  await page
    .getByLabel("Service profile", { exact: true })
    .selectOption("document");
  await update("Save ceilings and defaults");
  await expect(page.getByText("Changes saved.", { exact: true })).toBeVisible();
  await page.getByLabel("dev@fixture.test", { exact: true }).check();
  await update("Save assignments");
  await expect(
    page.getByLabel("dev@fixture.test", { exact: true }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await login("dev@fixture.test");
  await page.goto("/service-limits");
  await expect(
    page.getByRole("heading", { name: "Service Limits", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Application", { exact: true }).locator("option"),
  ).toHaveCount(1);
  await expect(
    page.getByText("Administrator limits and approvals", { exact: true }),
  ).toHaveCount(0);
  const output = page.getByLabel("Output tokens per request", { exact: true });
  await output.fill("123");
  await update("Save limits");
  await expect(output).toHaveValue("123");
  await output.fill("600");
  await expect(
    page.getByRole("button", { name: "Save limits", exact: true }),
  ).toBeDisabled();
  await update("Request approval");
  await expect(page.getByText(/^Pending ·/)).toBeVisible();
  await update("Reset to approved defaults");
  await expect(output).toHaveValue("512");
  await navigate(page, "Integration Docs", isMobile);
  await expect(
    page.getByRole("button", { name: "Copy for coding agent" }),
  ).toBeVisible();
  await page.getByLabel("Language", { exact: true }).selectOption("ar");
  await expect(
    page.getByRole("heading", { name: "وثائق الربط", exact: true }),
  ).toBeVisible();
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await navigate(page, "Service Limits", isMobile);
  await page.getByLabel("Language", { exact: true }).selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("heading", { name: "حدود الخدمة", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("فيديو", { exact: true })).toBeVisible();
  expect(
    await page
      .locator("html")
      .evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await page.getByRole("button", { name: "داكن", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("motion, chart tooltips, copy feedback and route transitions work across input modes", async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  const keysRoute = await page.request.get("/api-keys");
  expect(keysRoute.status()).toBe(200);
  expect(keysRoute.headers()["content-security-policy"]).toContain(
    "'strict-dynamic'",
  );
  await page.route(
    "**/api/control/analytics?scope=overview**",
    async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({
        response,
        json: {
          ...data,
          summary: { ...data.summary, _count: 487 },
          chart: [
            { day: "2026-12-02", requests: "12", cost: "12000000" },
            { day: "2026-12-03", requests: "27", cost: "27000000" },
          ],
        },
      });
    },
    { times: 1 },
  );
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");

  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByLabel("Email", { exact: true }).fill("admin@fixture.test");
  await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const counter = page
    .locator(".metric-number-current")
    .filter({ hasText: /^487$/ });
  await expect(counter).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "Budget" }),
  ).toBeAttached();

  const bars = page.getByRole("group", {
    name: "Usage over time",
    exact: true,
  });
  const first = bars.getByRole("button").first();
  const tooltip = page.locator(".chart-tooltip");
  if (isMobile) {
    await first.tap();
    await expect(tooltip).toContainText("12");
    await first.tap();
    await expect(tooltip).toHaveCount(0);
    expect(
      (
        await page
          .getByRole("button", { name: "Menu", exact: true })
          .boundingBox()
      )?.height,
    ).toBeGreaterThanOrEqual(44);
  } else {
    const metric = counter.locator("xpath=ancestor::article");
    await metric.hover();
    await expect
      .poll(() =>
        metric.evaluate(
          (node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m42,
        ),
      )
      .toBeLessThan(-2);
    await first.hover();
    await expect(tooltip).toContainText("12");
    await page.mouse.move(0, 0);
    await expect(tooltip).toHaveCount(0);
    await first.press("End");
    await expect(bars.getByRole("button").last()).toBeFocused();
    await expect(tooltip).toContainText("27");
    await page.keyboard.press("Escape");
    await expect(tooltip).toHaveCount(0);
  }

  await navigate(page, "Settings", isMobile);
  await expect(page).toHaveURL(/\/preferences$/);
  await navigate(page, "Team Management", isMobile);
  await navigate(page, "Audit log", isMobile);
  await navigate(page, "Mini applications", isMobile);
  let release = () => {};
  const syncing = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/control/applications/sync", async (route) => {
    await syncing;
    await route.continue();
  });
  try {
    await page
      .getByRole("button", { name: "Sync applications", exact: true })
      .click();
    await expect(page.locator(".sync-icon")).toHaveAttribute(
      "data-syncing",
      "true",
    );
  } finally {
    release();
  }
  await expect(
    page.getByRole("heading", { name: "Alsaf Lab", exact: true }),
  ).toBeVisible();
  await navigate(page, "API Keys", isMobile);
  const snippet = page.getByRole("button", {
    name: "Copy integration example",
    exact: true,
  });
  await snippet.click();
  await expect(snippet).toHaveAttribute("data-copy-state", "copied");
  await expect(
    page.getByRole("status").filter({ hasText: "Integration example copied" }),
  ).toBeVisible();
  const lab = page.locator(".app-card").filter({
    has: page.getByRole("heading", { name: "Alsaf Lab", exact: true }),
  });
  const generate = lab.getByRole("button", {
    name: "Generate key",
    exact: true,
  });
  if (await generate.isVisible()) {
    await generate.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm", exact: true })
      .click();
  }
  const copyKey = lab.getByRole("button", { name: "Copy", exact: true });
  await copyKey.click();
  await expect(copyKey).toHaveAttribute("data-copy-state", "copied");
  await navigate(page, "Integration Docs", isMobile);
  const envExample = page.locator("#docs-environment pre");
  await expect(envExample).toContainText("MINI_APP_ENGINE_KEY");
  await expect(
    page.getByRole("link", { name: "OpenAPI schema" }),
  ).toHaveAttribute("href", "/openapi.json");
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download guide (Markdown)" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("alsaf-engine-integration-en.md");
  await navigate(page, "Analytics", isMobile);
  await navigate(page, "Overview", isMobile);
  await page.goto("/overview");
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".metric-grid")).toBeVisible();
  if (isMobile) await page.setViewportSize({ width: 320, height: 720 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("mobile navigation closes on outside taps and Escape", async ({
  page,
  isMobile,
}) => {
  if (!isMobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await page.getByLabel("Email", { exact: true }).fill("admin@fixture.test");
  await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const sidebar = page.locator("#dashboard-sidebar");

  for (const locale of ["en", "ar"]) {
    if (locale === "ar")
      await page.getByLabel("Language", { exact: true }).selectOption("ar");
    const menu = page.getByRole("button", {
      name: locale === "en" ? "Menu" : "القائمة",
      exact: true,
    });
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await menu.click();
    await expect(sidebar).toBeVisible();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await sidebar.locator(".sidebar-brand").click();
    await expect(sidebar).toBeVisible();

    const bounds = await sidebar.boundingBox();
    const content = await page.locator(".content").boundingBox();
    if (!bounds || !content) throw new Error("Missing dashboard layout");
    const x = locale === "en" ? content.x + content.width - 5 : content.x + 5;
    const y = Math.max(content.y, bounds.y) + 8;
    expect(x < bounds.x || x > bounds.x + bounds.width).toBe(true);
    if (isMobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(sidebar).toBeHidden();
    await expect(menu).toHaveAttribute("aria-expanded", "false");

    await menu.click();
    await page.keyboard.press("Escape");
    await expect(sidebar).toBeHidden();
    await expect(menu).toBeFocused();
    await menu.click();
    await menu.click();
    await expect(sidebar).toBeHidden();
  }

  const menu = page.getByRole("button", { name: "القائمة", exact: true });
  await menu.click();
  await sidebar.getByRole("link", { name: "وثائق الربط" }).click();
  await expect(
    page.getByRole("heading", { name: "وثائق الربط", exact: true }),
  ).toBeVisible();
  await expect(sidebar).toBeHidden();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("usage tables show the registry name instead of the app ID", async ({
  page,
  isMobile,
}) => {
  await page.route("**/api/control/analytics?**", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const identity = { appId: "sample", appName: "ملخصجي" };
    await route.fulfill({
      response,
      json: {
        ...data,
        applications: [
          {
            ...identity,
            failures: 0,
            _count: { _all: 1 },
            _sum: { cost: "900000", inputTokens: 10, outputTokens: 2 },
            _avg: { latencyMs: 100, firstTokenMs: 50 },
          },
        ],
        users: [{ ...identity, userId: "fixture", _count: { userId: 1 } }],
        logs: [
          {
            ...identity,
            requestId: "fixture-request",
            userId: "fixture",
            createdAt: "2026-12-05T12:00:00Z",
            outcome: "SUCCESS",
            cost: "900000",
            latencyMs: 100,
          },
        ],
      },
    });
  });
  await page.goto("/");
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await page.getByLabel("Email", { exact: true }).fill("admin@fixture.test");
  await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const namedCells = page.getByRole("cell", { name: "ملخصجي", exact: true });
  const idCells = page.getByRole("cell", { name: "sample", exact: true });
  await expect(namedCells).toHaveCount(3);
  await expect(idCells).toHaveCount(0);
  await navigate(page, "Analytics", isMobile);
  await expect(namedCells).toHaveCount(3);
  await expect(idCells).toHaveCount(0);
  await page.getByLabel("Language", { exact: true }).selectOption("ar");
  await expect(namedCells).toHaveCount(3);
  await expect(idCells).toHaveCount(0);
});

test("reduced motion preserves visible keyboard focus", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  const email = page.getByLabel("Email", { exact: true });
  await email.press("Tab");
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toBeFocused();
  await expect(password).toHaveCSS("outline-style", "solid");
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toHaveCSS("transition-duration", "0s");
});
