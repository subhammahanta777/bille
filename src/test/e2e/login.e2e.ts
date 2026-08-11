import { expect, test } from "@playwright/test";

/**
 * Signs in with the seed owner (`src/db/seed.ts`) and confirms the session
 * resolves to *this* business, not just "auth succeeded" — the invoice list
 * must show this business's own numbering sequence (`INV-YY-NNN`, seeded by
 * `formatNumber`/`seedNumberingSequences`), which only renders if the signed-in
 * session's `business_id` matched the seeded owner's.
 */
test("signs in with the seeded owner and sees this business's own invoices", async ({ page }) => {
  await page.goto("/login");

  await page.locator('input[name="email"]').fill("owner@bille.test");
  await page.locator('input[name="password"]').fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();

  await page.waitForURL(/\/dashboard/);

  await page.goto("/invoices");
  await expect(page.getByText(/INV-\d{2}-\d{3}/).first()).toBeVisible();
});
