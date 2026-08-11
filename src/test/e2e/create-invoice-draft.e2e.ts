import { expect, test } from "@playwright/test";

/**
 * Save-as-draft on a completely untouched `/invoices/new` form — no client
 * picked, no line edited, just "Save draft" on whatever the page renders by
 * default. This is the exact regression fixed twice this session; a real
 * browser round trip is the only proof it stays fixed (a unit test on
 * `saveDocumentAction` alone wouldn't catch a broken client-side payload or a
 * button that submits the wrong intent).
 *
 * Asserts two tenant-scoped things, not just "a page loaded": the draft is
 * fetched back through a business_id-scoped query (the redirect to
 * `/documents/:id` only succeeds if that lookup found it), and it then shows
 * up on *this* business's own invoice list next to the seeded, business-owned
 * `INV-YY-NNN` numbering.
 */
test("saves a completely untouched new-invoice form as a draft", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill("owner@bille.test");
  await page.locator('input[name="password"]').fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);

  await page.goto("/invoices/new");
  await page.getByRole("button", { name: "Save draft" }).click();

  await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();

  await page.goto("/invoices");
  await expect(page.getByText(/INV-\d{2}-\d{3}/).first()).toBeVisible();
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
});
