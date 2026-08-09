# Requirements Document: Invoicing & Business Management Application

## 1. Overview and Purpose

The purpose of this application is to provide a self-hosted, self-managed platform for creating, sending, and tracking invoices and related business documents, managing clients and products, recording expenses, and reporting on business financial health. It is intended to replace a third-party SaaS invoicing tool (Billdu) so the business retains full ownership of its data and workflows. The primary user is a small business or consultancy that issues recurring and one-off invoices to a set of business clients, tracks payment status, and needs basic financial visibility.

The system should support the complete document lifecycle from draft creation through sending, payment tracking, and archival, while remaining simple enough for a single operator or small team to manage day to day.

## 2. Goals and Success Criteria

The application succeeds if a user can create and send a professional, fully branded invoice in under two minutes, immediately see which invoices are paid, unpaid, or overdue, and reproduce the monthly recurring billing that the business currently relies on. It should also give an at-a-glance financial summary comparable to the current dashboard, and allow all client and product data to be reused across documents without re-entry.

## 3. User Roles and Access

The system should support at least an owner/administrator role with full access to all documents, settings, and financial data, and a team-member role with configurable permissions (for example, the ability to create documents but not change tax or payment settings). It should also accommodate an external accountant role with read access to financial documents and exports. Each user authenticates with their own credentials, and the ability to add or remove team members and assign roles belongs to the owner. Password management and device/session control should be available to the owner.

## 4. Core Functional Requirements

### 4.1 Dashboard and Reporting

The application must provide a landing dashboard that summarizes financial status. It should display totals for issued invoices, paid amounts, and outstanding (unpaid) amounts, along with a breakdown of overdue balances. In the reference system these figures appear as a running total across the year (for example, a total invoiced figure, a total unpaid figure, and counts of documents). The dashboard should allow filtering by time period (such as the current year) and by document status. Visual summaries such as revenue over time and paid-versus-unpaid ratios would improve usability.

### 4.2 Invoices

Invoicing is the central feature. The system must allow the user to create a new invoice that captures a client (selected from saved clients or newly added), an issue date, a delivery date, a due date (with quick presets such as "14 days"), and an automatically generated sequential invoice number following a configurable scheme (for example, INV-YY-NNN). Each invoice contains one or more line items, and each line item records a description, quantity, unit of measure, unit price, an optional per-line discount percentage, and a tax rate percentage, with an automatically computed line total. The invoice should compute a subtotal, apply discounts and taxes, and present a final total.

The invoice editor must also support additional options including a deposit request, image attachments (JPG, PNG), and free-text notes. When creating a document, the user must be able to select a branding theme and logo or accept the configured defaults (see Section 5.1). Invoices must have a status that can be tracked and updated across the values Draft, Sent, Paid, Unpaid, and Overdue. Overdue status should be derived automatically when the due date has passed and the invoice remains unpaid. The user must be able to save, edit, duplicate, send, download as PDF, and mark invoices as paid.

An invoice list view must display all invoices with columns for number, client, issue and due dates, status, and amount, with filters for All, Paid, Unpaid, and Overdue, plus a time-period filter and bulk actions. The list should also show aggregate totals (total invoiced, total unpaid) at the bottom.

### 4.3 Recurring Invoices

The system must support recurring invoices so that a defined invoice template is automatically generated on a schedule. Each recurring definition should capture a name/description, an associated client, a billing interval (for example weekly, monthly, quarterly), the date of the next scheduled invoice, and the amount. The system should generate and optionally auto-send invoices at each interval and display upcoming scheduled invoices in a dedicated list.

### 4.4 Other Document Types

Beyond invoices, the application should support a family of related business documents that share the same line-item and client model. These include estimates (quotes sent to clients for approval), pro forma invoices, purchase orders, delivery notes, and credit notes. Each document type should support creation, editing, PDF export, and sending, and where appropriate should allow conversion from one type to another (for example, converting an approved estimate into an invoice, or issuing a credit note against an existing invoice). Documents should share numbering schemes appropriate to their type and be filterable and searchable in their own list views.

### 4.5 Expenses

The application must let users record and track expenses, capturing at minimum a vendor/description, date, category, amount, tax, and an optional receipt attachment. Expenses should feed into financial reporting so the user can see net position, not just revenue.

### 4.6 Clients

The system must maintain a client directory. Each client record should store a company name, a contact person, and contact details such as email, phone, and billing address, along with tax identifiers where relevant. The application should allow creating clients individually, importing clients in bulk (for example from CSV), and reusing saved clients when creating any document. A client list view should display client name and contact person with per-client actions, and a client detail view should show the history of documents associated with that client.

### 4.7 Services / Products

The application must maintain a catalog of reusable services and products. Each catalog entry should store a name/description, a default unit, a default price, and a default tax rate, so that line items can be populated quickly when creating documents. Users should be able to add, edit, and remove catalog items.

## 5. Settings and Configuration

The application must provide a settings area covering several domains. Business details settings should let the user manage the business name, contact information, logo, and the information that appears on documents. Payment options settings should allow configuration of bank account details and supported payment methods (for example card payments and PayPal), so that payment instructions can be embedded on invoices. Note that where sensitive financial credentials are involved, the user must enter these themselves.

Template design settings should allow customization of document templates, including default values, labels, branding, logos, and themes as detailed in Section 5.1. Client communication settings should govern email delivery of documents and automatic payment reminders, including reminder timing and message content. Tax settings should allow configuration of local tax and VAT rates and the fiscal year start date. The account section should include subscription/billing management (if the app itself is monetized), team management, and an API for integration with external systems and online stores. The system should also support accounting integrations comparable to the existing Xero synchronization for invoices.

### 5.1 Custom Logos and Invoice Themes

The application must allow the business to fully brand its invoices and other documents through custom logos and configurable visual themes, so that every document reflects the business's identity without manual editing.

**5.1.1 Logo Management.** The system should let the user upload one or more logo images (supporting common formats such as PNG, JPG, and SVG, with PNG and SVG preferred for transparency and scaling). Uploaded logos should be validated for file type and size, stored securely, and made available for reuse across all document types. The user should be able to set a default logo that appears automatically on new invoices, replace or remove the logo, and preview how it renders on a document before saving. The system should handle logo placement (for example, header-left, header-center, or header-right) and scale the image cleanly for both on-screen display and print-ready PDF output. Where the business operates under multiple brands, the system should optionally support multiple logo profiles that can be selected per document or per client.

**5.1.2 Invoice Themes and Styling.** The application should provide a set of predefined invoice themes (templates) that control the overall layout and visual style of the document. Users should be able to select a theme as the default and switch themes on a per-document basis. Beyond selecting a theme, the user should be able to customize key visual attributes, including a primary/accent color used for headings, table headers, and totals; secondary and text colors; and font family and size choices from a supported set. The theme should also govern the styling of the line-item table, the placement and formatting of totals, tax, and discount rows, and the header and footer areas.

Users should be able to configure which fields and labels appear on the document (for example, showing or hiding delivery date, notes, payment instructions, or a signature block) and to add custom footer text such as thank-you notes, payment terms, or legal disclaimers. All theme and branding choices should be presented with a live preview so the user can see the final appearance before applying changes.

**5.1.3 Consistency and Scope.** Logo and theme settings should apply consistently across all document types that share the branded layout, including invoices, estimates, pro forma invoices, purchase orders, delivery notes, and credit notes, while allowing per-document-type overrides where the business needs them. Themes should be saved as reusable named configurations so a user can define a style once and apply it repeatedly. The chosen branding must render identically in the on-screen preview, the emailed version, and the downloaded PDF.

**5.1.4 Data Model and Non-Functional Notes.** The data model should be extended so that branding assets (logos) and theme configurations are stored as first-class entities. A Theme entity should capture the color palette, font selections, layout template reference, field-visibility flags, and footer content, and it should be linkable at the account level (default), the document-type level, and optionally the individual document level. A Logo/Brand-asset entity should store the uploaded image, its format, and placement metadata. Uploaded assets must be validated and stored securely, served over encrypted connections, and included in data exports and backups so branding is preserved alongside the underlying records. Rendering should remain performant, producing high-resolution, print-quality output regardless of the selected theme or logo.

## 6. Non-Functional Requirements

The application should reliably generate accurate financial totals, since tax and discount computation errors have direct business consequences; all monetary calculations should be performed with decimal precision and consistent rounding rules. It should support multiple currencies and locale-appropriate date and number formatting. PDF generation must produce clean, professional, print-ready documents that faithfully reproduce the selected logo and theme. The system should be responsive and usable on desktop and mobile, since invoicing is often done on the go.

Data security is essential: all data should be transmitted over encrypted connections, sensitive credentials should be stored securely, and access should be gated by authentication and role-based authorization. The application should provide data export in open formats (CSV for records, PDF for documents) so the business is never locked in. Regular backups and an audit trail of document changes and status transitions are recommended.

## 7. Data Model Summary

The core entities are Clients, Products/Services, Documents (with subtypes Invoice, Estimate, Pro forma, Purchase order, Delivery note, Credit note, and Recurring invoice definitions), Line Items belonging to documents, Expenses, Payments, Users/Team members, Settings, Themes, and Brand assets (logos). A document references a client and contains many line items; each line item may reference a catalog product. A document also references a theme and a logo/brand asset, either inherited from account-level or document-type-level defaults or overridden individually. Documents carry a status, dates (issue, delivery, due), a numbering value, computed totals, optional attachments, and notes. Payments link to documents to drive paid/unpaid/overdue status. A Theme entity stores the color palette, font selections, layout template reference, field-visibility flags, and footer content; a Brand-asset entity stores logo images with format and placement metadata.

## 8. Migration Considerations

Before decommissioning the existing tool, the business should export all current clients and issued documents so historical records are preserved. The reference account currently holds a set of live invoices with paid, unpaid, and overdue statuses and running totals, along with saved clients and recurring billing arrangements, so the new system must be populated with this historical data (or at least the open items and client directory) before it becomes the system of record. Invoice numbering continuity should be preserved so the new system continues the existing sequence without gaps or duplicates. Existing branding assets (the business logo and any established document styling) should be recreated as a default theme in the new system so outgoing documents remain visually consistent with prior invoices.
