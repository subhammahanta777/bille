# QA handover — production E2E run on finvoyce.com (2026-08-10)

Claude hit its usage limit mid-run. This doc lets Codex continue the same test pass.
Full case list also at `scratchpad/prod-test-plan.md` (session-local); it is reproduced below so this file is self-contained.

## Environment

- **Target: PRODUCTION** — https://finvoyce.com (Render). This is the live app, not a staging copy.
- Deployed commit at time of testing: **`f52b782`** ("Move brand form-state out of the 'use server' actions file"). `origin/main` == local.
- Email delivery: **Resend HTTPS API** (`RESEND_API_KEY` set in Render). SMTP is blocked by Render — do not try to "fix" SMTP.
- Logo/brand storage: Cloudflare R2 (user confirmed the four `R2_*` vars are set).
- Workers (email/recurring/reminders) boot in-process via `src/instrumentation.ts`. Render logs should show
  `[instrumentation] register() running` / `email worker started` on each deploy.

## Test account (throwaway — created by this run)

| Field | Value |
|---|---|
| Email | `koficil335@lanvos.com` |
| Password | `Bille-QA-Prod-2026` |
| Owner name | QA Prod Tester |
| Business name | Northwind QA Ltd |

The password is a generated throwaway for a disposable inbox — it protects nothing real. Do **not** ask the
user for, or use, any of their real credentials.

### Reading the test inbox

The address is a temp-mail.org inbox held in the user's **regular (non-incognito) Chrome — "Browser 1 (macOS)"**.
- Open https://temp-mail.org/en/ in that browser; the inbox is bound to that browser's session cookie, so it
  loads `koficil335@lanvos.com` automatically. Use **Refresh** on the page to poll for new mail.
- Do **not** press **Delete** on that page — it discards the inbox and mints a new address, orphaning the account.
- Chrome extensions cannot see incognito tabs, which is why the user's original `bikira8268@rpaintel.com`
  incognito inbox was unusable; that address was abandoned. Ignore it.
- "Change address" is Premium-only — you cannot switch back to a chosen address.

## Progress so far

| Case | Result |
|---|---|
| A1 landing renders signed-out, Sign up + Sign in present | **PASS** |
| A2 signup validation (bad email, short password, mismatch) | **PASS** — all 4 messages correct |
| A3 create account → session + wizard starts | **PASS** |
| A4 business details | **IN PROGRESS** — form filled, **not yet submitted** |

Everything from A5 onward is **not started**.

### Exact resume point

Browser is on `https://finvoyce.com` at the wizard **Business details** step, signed in as the test account.
The form is already filled with: Northwind QA Ltd / koficil335@lanvos.com / 12 Test Street / London /
EC1A 1BB / GB. **Next action: click "Continue"**, then carry on from A5.

## Findings so far

1. **[Low / UX] Signup form clears every field on a validation error.**
   `/setup` — submitting with any invalid field returns correct messages but wipes name, email and both
   password boxes, forcing a full re-type. `createOwnerAction` returns `fieldErrors` but the form does not
   echo prior values back. Not a blocker; worth fixing (repopulate from the submitted FormData).

No other defects found yet.

## Remaining test cases

### A. Signup & onboarding
- A5 Wizard: currency/money step saves
- A6 Wizard: tax step saves
- A7 Wizard: numbering step saves
- A8 Wizard: branding step lists the **"Bille Default"** theme (regression — theme provisioning at signup)
- A9 `/setup/done` says **"confirm your email"** and links to `/verify-email` (regression — old copy wrongly
  promised "Go to your dashboard", which the gate then bounced)
- A10 Second signup with the same email → "already registered", no duplicate business

### B. Email verification
- B1 Verification email arrives in the temp-mail inbox (Resend)
- B2 Email renders correctly: brand, sender `info@finvoyce.com`, subject, working link.
  **Assert the link host is `https://finvoyce.com`, NOT `https://placeholder`** (regression — `APP_URL` was unset)
- B3 `/dashboard` while unverified → redirected to `/verify-email`
- B4 `/verify-email` resend works; rapid repeat shows the cooldown message
- B5 Sign-out button on `/verify-email` is a visible button and works (regression)
- B6 Click verify link → confirm → lands on dashboard with **no blank page / flicker** (regression — `refresh()` fix)
- B7 Re-using the same verify link → rejected (single-use)

### C. Login / session / reset
- C1 Sign out, sign back in
- C2 Wrong password → generic failure (no account enumeration)
- C3 Signed-in visit to `/` and `/login` → redirected to `/dashboard`
- C4 Password reset: request → email → set new password → sign in with it
  (if changed, record the new password at the top of this file)

### D. Branding (highest-value area — most recently fixed)
- D1 `/settings/branding` loads without "Something went wrong" (regression — `"use server"` crash, fixed in `f52b782`)
- D2 Upload a PNG logo → succeeds and appears in the list (exercises R2)
- D3 Upload button stays disabled until a file is chosen (regression)
- D4 First uploaded logo becomes the account default automatically
- D5 Duplicate "Bille Default" theme, change accent colour, set as default

### E. Clients
- E1 `/clients` empty state · E2 create client · E3 edit + persist · E4 search/filter · E5 CSV import

### F. Products
- F1 empty state · F2 create (name, unit price, tax rate, unit) · F3 edit + persist

### G. Invoices (core path)
- G1 `/invoices/new` with zero clients → "Add a client first" empty state (regression)
- G2 Create invoice: pick client, 2 line items (one from catalogue, one manual)
- G3 Totals maths: subtotal, tax, discount, total all correct
- G4 Save as draft → appears in `/invoices`
- G5 Issue → sequential number per the numbering scheme
- G6 Detail page renders
- G7 **Download PDF → the logo is present** (this was the user's original complaint) plus correct totals/branding
- G8 Send invoice by email to the temp-mail inbox → arrives with PDF attached
- G9 Record a payment → status becomes paid
- G10 Second invoice → number increments

### H. Other document types
- H1 Estimate create+issue+PDF · H2 Proforma · H3 Credit note against the issued invoice · H4 Delivery note / purchase order

### I. Recurring
- I1 Create a recurring definition · I2 "Generate now" produces an invoice

### J. Expenses
- J1 Record expense · J2 Upload receipt · J3 Appears in list + totals

### K. Dashboard & reports
- K1 Dashboard totals reconcile with created invoices · K2 Period filters · K3 `/reports` with data + date range

### L. Public payment link
- L1 Generate public link for an issued invoice
- L2 Open `/pay/<token>` signed-out (separate browser/profile) → invoice visible, PDF downloadable
- L3 Tampered/invalid token → does not resolve

### M. Settings
- M1 business details → reflected on next PDF · M2 numbering scheme respected · M3 default tax applied
- M4 payment/bank details appear on PDF · M5 `/settings/email` loads and shows config state correctly

### N. Team
- N1 Invite a teammate (needs a **second** disposable address) → email arrives
- N2 Accept invite → new user lands verified, no verification bounce

### O. Exports
- O1 CSV export downloads and parses · O2 Backup export produces a zip

## Rules for this run

**Do NOT:**
- Enter real payment details or execute any PayPal/financial transaction. Checking that `/pay/<token>` renders
  is fine; transacting is not.
- Do Xero OAuth (needs third-party credentials).
- Touch the user's real business account `subham.mahanta777@gmail.com` or its data.
- Load/stress test.
- Ask the user for, or handle, any real credential.

**Do:**
- Keep all test data inside the Northwind QA Ltd business created above.
- Use the temp-mail address as the "client" email anywhere a document gets emailed, so nothing reaches a real
  third party.
- Record every defect with: page/route, exact steps, expected vs actual, and a screenshot or the Render log line.
- Check Render logs after email-sending steps — the email worker logs `sent … via Resend` on success and
  `Email job "<template>" failed: <reason>` on failure.

## Cleanup (agreed with the user)

At the end of the run, **delete the test data via the app UI** (documents → clients → products → expenses →
logo/theme → business). Deleting through the UI doubles as coverage of the delete flows. Leave the user's real
account untouched. If anything cannot be deleted from the UI, list it here so the user can remove it manually.

## Known-good regressions to re-confirm (all fixed this session)

These were each broken in production and fixed; the run should prove they stay fixed:
`f52b782` branding page crash · `8133084` post-verify dashboard flicker · `c77cb15` Turbopack build ·
`f3b08d8` Resend delivery · `bd9cbf8` prominent sign-out · `c0ef5e1` recurring worker `refresh()` ·
`d757ac4` instrumentation location (workers actually start) · plus theme-at-signup and the `/setup/done` copy.
