# Bille production E2E report — finvoyce.com — 2026-08-10

## Verdict

**NO-GO for production invoicing.** The signup/onboarding, branding, client, product, expense, estimate, and basic reporting paths mostly work, but invoice issuance is broken at the database update. The team page also exposes users from other businesses to a brand-new tenant, including the explicitly excluded real account.

Case totals: **46 PASS · 10 FAIL · 12 BLOCKED (68 total)**.

Target: `https://finvoyce.com` (production). The prior handover identified deployed commit `f52b782` at the start of the run.

## Test identity and isolation

The handover account's temp-mail session was unavailable in this browser, so the run used a new recoverable disposable inbox and isolated business:

| Field | Value |
|---|---|
| Email | `taxamo6370@careney.com` |
| Password | `Bille-QA-Prod-2026!` |
| Owner | QA Prod Tester |
| Business | Northwind QA Two Ltd |

No action was taken on `subham.mahanta777@gmail.com`, its devices, or its business data. The address appeared unexpectedly on the fresh tenant's Team page; no Manage/Add/Sign-out control was used there.

## Release-blocking findings

### P0-1 — Cross-tenant user disclosure on Team page

- Route: `/settings/team`
- Steps: sign up a brand-new business, verify it, then open Team and devices.
- Expected: only the new business owner is listed.
- Actual: the page reports **5 active owners** and reveals names, email addresses, roles, device counts, session addresses, last-used timestamps, and expiry timestamps belonging to other businesses. It includes `subham.mahanta777@gmail.com`, the prior handover account `koficil335@lanvos.com`, and other unrelated users.
- Impact: tenant isolation/privacy breach. N1/N2 were stopped because team mutations were unsafe.

### P0-2 — Invoice issuance fails; send path leaks raw SQL

- Routes: `/documents/98153a75-d15f-4078-9598-ab44092fb4ae` and `/invoices/98153a75-d15f-4078-9598-ab44092fb4ae/send`
- Steps: create a valid GBP invoice with two lines, save it as draft, then click **Issue and number**.
- Expected: status becomes unpaid and number `INV-26-001` is allocated.
- Actual: the detail page displays minified React error `#441`; a clean reload still shows Draft.
- Send-path reproduction: open Send and click **Send**. The page exposes the raw failed update query and parameters for `documents.status = unpaid`, number `INV-26-001`, sequence `1`, and the document UUID. No email is queued.
- Scope: blocks G5, G7-G10, H3, K1, L1-L2, and full M1/M2/M4 PDF validation.
- Important contrast: estimate issuance succeeds (`EST-26-001`), so the failure is specific to the invoice/unpaid transition rather than numbering in general.

### P0-3 — Verification does not land on dashboard

- Route: `/verify/<token>`
- Steps: open the latest verification email, click its link, then click **Confirm email address**.
- Expected: automatic navigation to `/dashboard` with no blank/flicker.
- Actual: the page remains on `/verify/<token>` indefinitely with `Email address confirmed` and a manual **Continue** link. Clicking Continue reaches the dashboard.

## Other defects

### P1 — Password-reset flow is absent

- Login page has no reset link.
- Signed-out `/forgot-password` redirects to `/login?next=%2Fforgot-password`; after signing in, `/forgot-password` is a 404.
- The Team page only offers an authenticated current-password change; no request-email-reset flow exists.

### P1 — Recurring creation is unavailable

- `/recurring` only shows the empty state; there is no New/Create action.
- The obvious `/recurring/new` route renders a blank page.
- I1 and I2 cannot be executed.

### P1 — Email settings report the wrong production state

- `/settings/email` says `No SMTP server is configured, so nothing can be transmitted.`
- Verification and resend messages were successfully delivered through Resend during this same run.
- This is misleading/incorrect production status reporting.

### P1 — Export/backup UI is missing

- Clients and Documents expose no CSV export control.
- Settings exposes no backup/export entry.
- `/settings/export` renders a blank page.

### P2 — Sender display name is misspelled

- Verification messages arrive from `info@finvoyce.com`, but the visible sender display name is `"Finvoice"`.
- Subject, body branding, `https://finvoyce.com/verify/...` link, single-use behavior, and delivery otherwise pass.

### P2 — Signup clears all fields after validation/server errors

- Reproduced in the prior handover and again on duplicate signup.
- Error copy is correct, but name/email/password/confirm are all cleared.

### P2 — Payment fields cannot be cleared with blank values

- `/settings/payments` reports `Payment options saved` after the test values are blanked.
- Reloading shows the prior dummy values still present.
- No clear action is exposed on that page.

## Case matrix

Legend: PASS = exercised successfully; FAIL = product behavior did not meet the case; BLOCKED = prerequisite/product blocker made a meaningful execution impossible.

### A. Signup and onboarding

| Case | Result | Evidence |
|---|---|---|
| A1 | PASS | Signed-out landing shows Sign up and Sign in. |
| A2 | PASS | Prior handover verified bad email, short password, and mismatch messages. |
| A3 | PASS | New account established a session and opened `/setup/business`. |
| A4 | PASS | Business details saved. |
| A5 | PASS | GBP, `en-GB`, and money defaults saved. |
| A6 | PASS | Tax/fiscal-year step saved. |
| A7 | PASS | Default schemes rendered, including `INV-26-001`. |
| A8 | PASS | Signup-created `Bille Default` theme was present and in use. |
| A9 | PASS | `/setup/done` says to confirm email and links to `/verify-email`. |
| A10 | PASS | Duplicate signup returns `That email is already registered` / `Already registered`; no second wizard/business opened. |

### B. Email verification

| Case | Result | Evidence |
|---|---|---|
| B1 | PASS | Verification and resend messages arrived at temp-mail via `info@finvoyce.com`. |
| B2 | FAIL | Subject/body/link pass; sender display name is `"Finvoice"`. Link host is correctly `https://finvoyce.com`, not placeholder. |
| B3 | PASS | `/dashboard` redirects the unverified session to `/verify-email`. |
| B4 | PASS | First resend says `Verification link sent`; rapid repeat says `Wait 55s`. |
| B5 | PASS | Prominent Sign out button works and lands on `/login`. |
| B6 | FAIL | Confirmation succeeds but remains on verify page until manual Continue. |
| B7 | PASS | Reusing the confirmed token returns invalid/expired; the pre-resend token is also invalidated. |

### C. Login and session

| Case | Result | Evidence |
|---|---|---|
| C1 | PASS | Sign out and subsequent sign-in succeed. |
| C2 | PASS | Wrong password returns generic `That email address and password do not match an account.` |
| C3 | PASS | Signed-in `/` and `/login` both redirect to `/dashboard`. |
| C4 | FAIL | No password-reset request flow; `/forgot-password` is auth-gated then 404. |

### D. Branding

| Case | Result | Evidence |
|---|---|---|
| D1 | PASS | `/settings/branding` loads without the prior server-action crash. |
| D2 | PASS | Repository `src/app/icon.png` uploaded and appeared as `QA App Icon` (R2 path exercised). |
| D3 | PASS | Upload button disabled before file selection and enabled afterward. |
| D4 | PASS | First logo automatically showed Default. |
| D5 | PASS | Duplicated Bille Default, set copy as default, renamed it `QA Green Theme`, changed accent to `#0A7D5A`, and saved. |

### E. Clients

| Case | Result | Evidence |
|---|---|---|
| E1 | PASS | Correct zero-client empty state. |
| E2 | PASS | Created Contoso QA Client with email, GBP, and payment terms. |
| E3 | PASS | Updated contact to Ada QA Updated and terms to 45 days; persisted. |
| E4 | PASS | Search produced `No matching clients`; Active/Archived/All filters routed correctly. |
| E5 | PASS | Valid one-row CSV previewed and imported (`Imported 1`, `Skipped 0`, `Failed 0`). Duplicate-email row was correctly skipped in an earlier attempt. |

### F. Products

| Case | Result | Evidence |
|---|---|---|
| F1 | PASS | Correct empty catalogue state. |
| F2 | PASS | Created QA Consulting, GBP 100/hour, 20% tax. |
| F3 | PASS | Renamed to QA Consulting Updated and changed price to GBP 120; persisted. |

### G. Invoices

| Case | Result | Evidence |
|---|---|---|
| G1 | PASS | Zero-client composer shows `Add a client first`. |
| G2 | PASS | Built two-line invoice: catalogue line plus manual line. |
| G3 | PASS | Subtotal GBP 290; discount GBP 24; net GBP 266; tax GBP 53.20; total GBP 319.20. |
| G4 | PASS | Saved draft appears in `/invoices` as Draft at GBP 319.20. |
| G5 | FAIL | Issue action gives React #441 and remains Draft; send path exposes failed SQL update. |
| G6 | PASS | Draft detail renders lines, totals, notes, client, theme, history, and attachments sections. |
| G7 | BLOCKED | Draft PDF download endpoint was triggered, but an issued invoice/PDF and visual logo assertion could not be completed after G5. |
| G8 | FAIL | Send page renders preview, but Send fails during issuance; no email/attachment delivered. |
| G9 | BLOCKED | Payment recording requires an issued/unpaid invoice. |
| G10 | BLOCKED | Second issued invoice/sequence increment cannot be reached. |

### H. Other document types

| Case | Result | Evidence |
|---|---|---|
| H1 | PASS | Estimate created, issued as `EST-26-001`, and PDF download triggered. |
| H2 | PASS | Pro forma draft created and PDF download triggered. |
| H3 | BLOCKED | Credit note against issued invoice requires G5. |
| H4 | PASS | Delivery note and purchase order drafts both render correctly. |

### I. Recurring

| Case | Result | Evidence |
|---|---|---|
| I1 | FAIL | No creation control; `/recurring/new` is blank. |
| I2 | FAIL | Generate-now flow is unreachable because definitions cannot be created. |

### J. Expenses

| Case | Result | Evidence |
|---|---|---|
| J1 | PASS | Recorded QA Supplies, GBP 100 net, GBP 20 tax, Office category. |
| J2 | PASS | PNG receipt uploaded and listed through authenticated receipt route. |
| J3 | PASS | Ledger showed one expense and totals GBP 100 net / 20 tax / 120 total. |

### K. Dashboard and reports

| Case | Result | Evidence |
|---|---|---|
| K1 | BLOCKED | Draft invoice is correctly excluded, but issued invoice totals cannot be verified after G5. |
| K2 | PASS | Quarter, 2026, and All time filters route and render. |
| K3 | PASS | Reports renders expense data and reconciles GBP 100 cost / GBP -100 net / GBP -20 tax; built-in period links work. No custom date-range UI is present. |

### L. Public payment link

| Case | Result | Evidence |
|---|---|---|
| L1 | BLOCKED | Requires an issued invoice. |
| L2 | BLOCKED | Requires the public token from L1. |
| L3 | PASS | `/pay/not-a-real-production-token` returns a 404 and no invoice data. |

### M. Settings

| Case | Result | Evidence |
|---|---|---|
| M1 | BLOCKED | Business name update persisted, but next issued-invoice PDF validation is blocked by G5. |
| M2 | BLOCKED | Changing invoice prefix to `QAI` changed the next-number preview to `QAI-26-001`; actual allocation is blocked by G5. Prefix was restored to `INV`. |
| M3 | PASS | Changing default tax to 15% produced a new line at `15.0000`; restored to 20%. |
| M4 | BLOCKED | Dummy bank details persisted, but PDF appearance cannot be verified after G5. Blanking fields did not clear them. |
| M5 | FAIL | `/settings/email` loads but incorrectly says no SMTP means nothing can be transmitted despite working Resend delivery. |

### N. Team

| Case | Result | Evidence |
|---|---|---|
| N1 | BLOCKED | Unsafe due cross-tenant user disclosure; UI also says `Create an account and hand the password over directly`, not invite-by-email. |
| N2 | BLOCKED | No invitation acceptance flow was safely reachable. |

### O. Exports

| Case | Result | Evidence |
|---|---|---|
| O1 | FAIL | No CSV export control on Clients/Documents. |
| O2 | FAIL | No backup export control; `/settings/export` is blank. |

## Cleanup performed

Deleted through the app UI:

- invoice, pro forma, delivery note, and purchase-order drafts;
- expense and its receipt;
- imported Fabrikam client;
- product/catalogue item;
- uploaded logo;
- custom theme.

Restored:

- account default theme to Bille Default;
- trading name to Northwind QA Two Ltd;
- invoice prefix to `INV`;
- default tax to 20%.

Could not fully remove through the UI:

- `EST-26-001` remains as a **Cancelled** audit record;
- Contoso QA Client remains **Archived** because it has document history;
- the test account/business has no visible delete-business control;
- dummy payment values remain (`Northwind QA Test`, `QA Test Bank`, `00000000`, `00-00-00`) because saving blanks reports success but retains them.

## Recommended fix order and rerun gate

1. Fix tenant scoping on Team/users/sessions before any further team testing.
2. Fix the invoice `draft -> unpaid` update and replace raw SQL/client errors with a generic error plus server-side correlation ID.
3. Re-run G5-G10, H3, K1, L1-L2, and M1/M2/M4 as one contiguous invoice pass.
4. Fix post-verification navigation, then re-run B6/B7.
5. Add or repair password reset, recurring creation/generate-now, and exports.
6. Make email settings aware of the active Resend transport and correct the `Finvoice` sender display name.
