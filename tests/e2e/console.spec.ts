import { expect, test, type Page } from "@playwright/test";
import { changedPassword, DEMO_PASSWORD } from "../support/fixture";

async function english(page: Page) {
  await page.goto("/");
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
}
async function login(
  page: Page,
  user = "admin@fixture.test",
  password = DEMO_PASSWORD,
) {
  await page.getByLabel("Email", { exact: true }).fill(user);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("Arabic is the default, English switches direction, and dark mode persists on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 365, height: 780 });
  const http = await page.goto("/");
  expect(http?.headers()["content-security-policy"]).toContain(
    "'strict-dynamic'",
  );
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("heading", { name: "محرّك الذكاء الاصطناعي" }),
  ).toBeVisible();
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await login(page);
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(wide).toBe(false);
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(
    page.getByRole("link", { name: "Mini applications" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
});

test("administrator syncs applications, generates and reveals keys, and views analytics and audit", async ({
  page,
}) => {
  await english(page);
  await login(page);
  await page.getByRole("link", { name: "Mini applications" }).click();
  await page.getByRole("button", { name: "Sync applications" }).click();
  const lab = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Alsaf Lab" }) });
  await expect(lab).toBeVisible();
  await expect(
    page.getByText("<b>Text only</b>", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("b").filter({ hasText: /^Text only$/ }),
  ).toHaveCount(0);
  await lab.getByRole("button", { name: "Generate key" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm" })
    .click();
  await lab.getByRole("button", { name: "Reveal" }).click();
  await expect(page.getByRole("dialog").locator("code")).toHaveText(
    /^alsaf_live_/,
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await lab.getByRole("link", { name: "View usage" }).click();
  await expect(
    page.getByRole("heading", { name: "Analytics", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Application", exact: true }),
  ).toHaveValue("sample");
  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(
    page.getByText("KEY_REVEAL", { exact: true }).first(),
  ).toBeVisible();
});

test("developer cannot access admin controls and temporary password accounts can change their password", async ({
  page,
  browser,
  baseURL,
}) => {
  await english(page);
  await login(page);
  await page.getByRole("link", { name: "Team Management" }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill("browser-new@fixture.test");
  await dialog.getByLabel("Temporary password").fill(DEMO_PASSWORD);
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("browser-new@fixture.test")).toBeVisible();
  const separate = await browser.newPage({ baseURL });
  await english(separate);
  await login(separate, "browser-new@fixture.test");
  await expect(
    separate.getByText(
      "Change your temporary password before using the dashboard.",
    ),
  ).toBeVisible();
  await separate.getByLabel("Current password").fill(DEMO_PASSWORD);
  await separate.getByLabel("New password").fill(changedPassword);
  await separate.getByRole("button", { name: "Change password" }).click();
  await expect(
    separate.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await login(separate, "browser-new@fixture.test", changedPassword);
  await expect(
    separate.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
  await expect(
    separate.getByRole("link", { name: "Team Management" }),
  ).toHaveCount(0);
  await expect(separate.getByRole("link", { name: "Audit log" })).toHaveCount(
    0,
  );
  await separate.getByRole("link", { name: "Mini applications" }).click();
  await expect(
    separate.getByRole("button", { name: "Sync applications" }),
  ).toHaveCount(0);
  await separate.close();
});

test("a delayed request shows a skeleton and a failed request shows recovery", async ({
  page,
}) => {
  await english(page);
  await page.route("**/api/control/analytics?*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({
      status: 503,
      json: { error: { code: "SERVICE_UNAVAILABLE" } },
    });
  });
  await login(page);
  await expect(page.getByLabel("Loading…")).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "could not be completed" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("founder can reset and restore a secondary administrator from Team Management", async ({
  page,
  browser,
  baseURL,
}) => {
  const email = "browser-admin@fixture.test";
  await english(page);
  await login(page);
  await page.getByRole("link", { name: "Team Management" }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Role").selectOption("ADMIN");
  await dialog.getByLabel("Temporary password").fill(DEMO_PASSWORD);
  await dialog.getByRole("button", { name: "Confirm" }).click();
  const row = page.getByRole("row").filter({ hasText: email });
  await expect(row).toContainText("Administrator");
  await row.getByRole("button", { name: "Reset password" }).click();
  await dialog.getByLabel("Temporary password").fill(changedPassword);
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(dialog).toHaveCount(0);
  const separate = await browser.newPage({ baseURL });
  await english(separate);
  await login(separate, email, changedPassword);
  await expect(
    separate.getByText(
      "Change your temporary password before using the dashboard.",
    ),
  ).toBeVisible();
  await row.getByRole("button", { name: "Delete account" }).click();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(row).toContainText("Deleted");
  await row.getByRole("button", { name: "Restore account" }).click();
  await expect(dialog.getByLabel("Email")).toHaveValue(email);
  await expect(dialog.getByLabel("Role")).toHaveValue("ADMIN");
  await dialog.getByLabel("Temporary password").fill(DEMO_PASSWORD);
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(row).toContainText("Active");
  await separate.close();
});
