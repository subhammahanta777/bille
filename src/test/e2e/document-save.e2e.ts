import { expect, test } from "@playwright/test";

/**
 * Saving a document that actually has a client and a line on it.
 *
 * `create-invoice-draft.e2e.ts` already covers "Save draft" on an untouched
 * form — deliberately, because that was its own regression. It picks no client
 * and edits no line, so it exercises the *empty* payload and proves nothing
 * about the path a real user takes.
 *
 * A production QA pass reported that every real save fails with the generic
 * "That could not be saved. Nothing was changed — try again.", for a manual
 * line, a catalogue-backed line, a draft and an issue, on invoices and
 * estimates alike. That message comes from the catch around the write
 * transaction in `saveDocumentAction`, so the failure is in the database write
 * rather than in validation — which would have returned a field error instead.
 *
 * These tests are the reproduction. If the report is right they fail here; if
 * they pass, the defect is specific to the production environment (schema
 * drift, or data that local seeding does not produce) and the next step is the
 * server log rather than the source.
 */

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill("owner@bille.test");
  await page.locator('input[name="password"]').fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
}

/** Picks the first real client in the editor's Client select. */
async function chooseFirstClient(page: import("@playwright/test").Page) {
  const select = page.getByLabel("Client");
  const values = await select.locator("option").evaluateAll((opts) =>
    opts.map((o) => (o as HTMLOptionElement).value).filter((v) => v !== ""),
  );
  expect(values.length, "the seed should provide at least one client").toBeGreaterThan(0);
  await select.selectOption(values[0]!);
}

async function fillFirstLine(page: import("@playwright/test").Page) {
  await page.getByLabel("Description").first().fill("QA reproduction line");
  await page.getByLabel("Quantity").first().fill("1");
  await page.getByLabel("Unit price").first().fill("100");
  await page.getByLabel("Tax rate percent").first().fill("20");
}

test("saves an invoice draft that has a client and a line", async ({ page }) => {
  await signIn(page);
  await page.goto("/invoices/new");

  await chooseFirstClient(page);
  await fillFirstLine(page);

  await page.getByRole("button", { name: "Save draft" }).click();

  // The whole report, in one assertion: a real save must leave the editor.
  await expect(page.getByText(/could not be saved/i)).toHaveCount(0);
  await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/, { timeout: 15_000 });
});

test("issues an invoice that has a client and a line", async ({ page }) => {
  await signIn(page);
  await page.goto("/invoices/new");

  await chooseFirstClient(page);
  await fillFirstLine(page);

  await page.getByRole("button", { name: /^Issue/ }).click();

  await expect(page.getByText(/could not be saved/i)).toHaveCount(0);
  await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  // Issuing must allocate a number from the business's own sequence.
  await expect(page.getByText(/INV-\d{2}-\d{3}/).first()).toBeVisible();
});

test("saves an estimate draft that has a client and a line", async ({ page }) => {
  await signIn(page);
  await page.goto("/invoices/new?type=estimate");

  await chooseFirstClient(page);
  await fillFirstLine(page);

  await page.getByRole("button", { name: "Save draft" }).click();

  await expect(page.getByText(/could not be saved/i)).toHaveCount(0);
  await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/, { timeout: 15_000 });
});
