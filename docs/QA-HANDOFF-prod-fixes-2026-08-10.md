# Claude handover — production E2E fixes and rerun — 2026-08-10

## Verdict

**GO, with two browser-environment-blocked export download assertions.**

The production rerun finishes at **66 PASS · 0 FAIL · 2 BLOCKED (68 total)**. Every product defect and every invoice-dependent blocked case from the original Codex report now passes on `https://finvoyce.com`. O1 and O2 remain blocked because the Codex in-app browser rejected authenticated `Content-Disposition` downloads three times; the export UI and routes themselves load correctly.

The starting report is `docs/QA-REPORT-prod-e2e-2026-08-10-codex.md`. Its historical matrix is intentionally unchanged so it remains an accurate record of the pre-fix deployment.

## Production commits

All commits are on `main` and were pushed to `origin/main`, triggering Render automatically.

| Commit | Change |
|---|---|
| `fb33526` | Tenant-scoped Team queries; tenant-scoped document-number uniqueness and migration; verification, password-reset discovery, signup field retention, recurring creation, export discovery, invitation UI, email-state copy, sender name, and generic delivery errors. |
| `6bcc1cb` | Route business document email through Resend on Render, using the verified Bille From address and the business address as Reply-To. |
| `d70f743` | Add the invoice public-link control and report active Resend delivery on Email Settings. |
| `52057bf` | Avoid the cached/blank App Router transition after email verification by returning success and performing a full document navigation. |

## Fixed findings and production evidence

- **Tenant isolation:** `/settings/team` on the fresh QA tenant lists only that tenant's owner. No unrelated user, device, address, or `subham.mahanta777@gmail.com` data is present. Integration coverage now proves two businesses are isolated.
- **Invoice numbering:** two tenants may independently issue the same formatted number. The QA tenant issued `INV-26-001` and `INV-26-002` sequentially without a global unique-index collision or raw SQL error.
- **Invoice/PDF:** the two-line invoice calculated £170 subtotal, £5 discount, £165 net, £33 tax, and £198 total. Its PDF is a clean one-page document with the uploaded logo, business/client details, numbering, totals, and payment details.
- **Invoice delivery:** `INV-26-002` arrived at the disposable inbox from visible sender `"Bille" <info@finvoyce.com>` with `Invoice-INV-26-002.pdf`. Document history records delivery via Resend.
- **Payments/dashboard:** recording £198 made `INV-26-001` Paid. Before cleanup, all-time dashboard totals reconciled to £396 invoiced, £198 received, £198 outstanding, and £0 overdue.
- **Verification:** two new owners were exercised. Unverified `/dashboard` redirected to `/verify-email`; the email arrived with a real finvoyce.com link; confirmation now renders the dashboard without the blank page. Reused verification tokens are rejected.
- **Password reset:** the public `/forgot-password` alias sent a reset email, the disposable teammate set a new password, and then signed in with it.
- **Team invitation:** invitation email arrived, acceptance created a verified Team member, and the user landed directly on the dashboard without a verification bounce.
- **Recurring:** `Codex Monthly Regression` was created from the QA client/product and Generate now produced a draft invoice.
- **Public link:** a 30-day link was created for `INV-26-002`. While fully signed out, `/pay/<token>` showed the invoice and Download PDF control with no account navigation. A one-character token mutation returned 404.
- **Settings:** Branding loads; first logo upload became default; Email Settings reports active HTTPS/Resend delivery; business, numbering, tax, and bank-detail behavior was reflected in documents/PDFs. Blank payment fields do clear when the controlled fields are edited with real keyboard selection/deletion—the earlier failure was an automation `.fill("")` artifact.
- **Credit note:** `CN-26-001` was issued against `INV-26-001` with the expected -£198 total.

## Final case deltas

All previously failed or blocked cases now pass: **B2, B6, C4, G5, G7, G8, G9, G10, H3, I1, I2, K1, L1, L2, M1, M2, M4, M5, N1, and N2**.

The signup safe fields, sender typo, payment-field clearing, recurring discovery, export discovery, and Team isolation defects also no longer reproduce.

### Remaining blocked cases

| Case | Status | Evidence / next action |
|---|---|---|
| O1 CSV export downloads and parses | BLOCKED by browser runtime | `/exports` lists authenticated RFC 4180 CSV routes for clients, products, documents, lines, payments, expenses, and audit log. The in-app browser timed out waiting for the download and also produced `ERR_BLOCKED_BY_CLIENT` on direct navigation. Recheck once in normal Chrome or with an HTTP client carrying a disposable-account session. |
| O2 backup export produces ZIP | BLOCKED by browser runtime | Backup control and `/exports/backup` are present. Do the same normal-browser download check and inspect the ZIP entries. |

Do not change product code merely to accommodate this runner: the same download restriction occurred three times, while PDF download had already worked in the same production run.

## Automated verification

- TypeScript: clean (`pnpm typecheck`).
- ESLint: 0 errors, 13 pre-existing warnings.
- Unit: **680/680 passed** across 61 files.
- Integration: **53/53 passed** across 13 files.
- Playwright: **2/2 passed**.
- Production webpack build: passed, all routes generated successfully.

Turbopack production build was not used as the release gate because the local runner twice denied its process/port behavior. The webpack production build is green.

## Production cleanup and residual QA data

Everything stayed inside disposable test businesses. The real `subham.mahanta777@gmail.com` account and its business were never mutated.

Cleanup completed through the UI:

- removed the disposable invited teammate after invitation/reset coverage;
- deleted the draft created by recurring Generate now;
- paused `Codex Monthly Regression` so it will not generate future invoices;
- cancelled unpaid `INV-26-002` and `CN-26-001`;
- cleared dummy bank/payment fields.

The isolated `Northwind QA Two Ltd` business intentionally retains the paid `INV-26-001`, cancelled audit records, linked QA client/product, and the uploaded QA logo because issued/paid history is not destructively deletable and the browser's confirmation dialog stalled during the final logo removal attempt. The public link for cancelled `INV-26-002` expires after 30 days. Two verification-only disposable businesses also remain because the product exposes no delete-business control.

## Claude's next action

Use a normal browser session for O1/O2 only. If both files download and validate, update the final total to **68 PASS · 0 FAIL · 0 BLOCKED**. Otherwise record the response status, headers, downloaded filename/size, and archive contents before proposing any code change.

