import { expect, test } from "@playwright/test";

/**
 * Picking a template must change the invoice and nothing else.
 *
 * The regression: `sr-only` is `position: absolute`, and a `<label>` is
 * `static` by default, so the visually-hidden radio did not sit where its
 * label was drawn — it resolved against a far-off positioned ancestor, roughly
 * 1400px away. Clicking the label focused that input and the browser dutifully
 * scrolled to its *real* position, throwing the page to the very bottom. The
 * form column's `overscroll-contain` then made scrolling back up awkward.
 *
 * The fix is one rule in `globals.css` (`label:has(> .sr-only)` →
 * `position: relative`). It is CSS and focus behaviour, so only a real browser
 * can prove it: there is no unit test that would have caught this, which is
 * exactly why it reached production.
 *
 * `scrollIntoViewIfNeeded()` runs *before* the scroll position is recorded on
 * purpose. Playwright auto-scrolls a target into view as part of `click()`, and
 * that legitimate movement would otherwise be indistinguishable from the bug.
 * Settling the element first means any movement measured after the click is the
 * defect and nothing else.
 */
test("picking a template does not scroll the page", async ({ page }) => {
  await page.goto("/");

  const vintage = page.getByRole("radio", { name: /Vintage/ });
  const label = page.locator("label").filter({ has: vintage });

  await label.scrollIntoViewIfNeeded();
  await expect(label).toBeVisible();

  const before = await page.evaluate(() => window.scrollY);
  await label.click();
  await expect(vintage).toBeChecked();

  // The whole bug, in one assertion.
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

/**
 * The theme picker is the template picker's twin — same `sr-only`-radio-in-a-
 * label shape, same card, and it had the same defect for the same reason. A
 * fix that only covered the control someone happened to report would have left
 * this one broken.
 */
test("picking a theme does not scroll the page", async ({ page }) => {
  await page.goto("/");

  const sage = page.getByRole("radio", { name: /Sage/ });
  const label = page.locator("label").filter({ has: sage });

  await label.scrollIntoViewIfNeeded();
  await expect(label).toBeVisible();

  const before = await page.evaluate(() => window.scrollY);
  await label.click();
  await expect(sage).toBeChecked();

  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

/**
 * The other half of the requirement: not scrolling is only correct if the
 * sheet still re-renders. A "fix" that quietly stopped the preview updating
 * would pass both tests above.
 */
test("picking a template still refreshes the invoice", async ({ page }) => {
  await page.goto("/");

  const frame = page.locator("iframe").first();
  await expect(frame).toHaveAttribute("srcdoc", /./, { timeout: 15_000 });
  const before = await frame.getAttribute("srcdoc");

  const genz = page.getByRole("radio", { name: /GenZ/ });
  await page.locator("label").filter({ has: genz }).click();
  await expect(genz).toBeChecked();

  await expect
    .poll(async () => await frame.getAttribute("srcdoc"), { timeout: 15_000 })
    .not.toBe(before);
});
