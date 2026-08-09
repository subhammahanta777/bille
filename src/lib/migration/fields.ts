/**
 * What a migration file may contain, and how its headers are matched to it.
 *
 * Two datasets, because that is how every invoicing tool exports: a client
 * directory, and a flat list of issued documents with their totals and their
 * paid/unpaid state. §8 asks for both ("all current clients and issued
 * documents … with paid, unpaid, and overdue statuses and running totals").
 *
 * Pure module: the mapping UI is a client component and needs the same field
 * list, labels and aliases the Server Action validates against. One definition,
 * so the preview and the import cannot drift.
 */

import { normaliseHeader } from "./csv";

export const MIGRATION_DATASETS = ["clients", "documents"] as const;
export type MigrationDataset = (typeof MIGRATION_DATASETS)[number];

export const DATASET_LABELS: Record<MigrationDataset, string> = {
  clients: "Clients",
  documents: "Issued documents",
};

export const DATASET_DESCRIPTIONS: Record<MigrationDataset, string> = {
  clients: "The client directory: company names, contacts and billing addresses.",
  documents:
    "Historical invoices and other issued documents, with their totals and their paid, unpaid or overdue status.",
};

/* -------------------------------------------------------------------------- */
/* Client fields                                                              */
/* -------------------------------------------------------------------------- */

export const CLIENT_FIELDS = [
  "companyName",
  "contactPerson",
  "email",
  "phone",
  "website",
  "billingAddressLine1",
  "billingAddressLine2",
  "billingCity",
  "billingRegion",
  "billingPostalCode",
  "billingCountry",
  "taxNumber",
  "registrationNumber",
  "currency",
  "defaultPaymentTermsDays",
  "notes",
] as const;

export type ClientField = (typeof CLIENT_FIELDS)[number];

/* -------------------------------------------------------------------------- */
/* Document fields                                                            */
/* -------------------------------------------------------------------------- */

/**
 * A historical document is a *summary*, not an itemised invoice: exports carry
 * a number, a client, dates, a status and a set of totals. The figures are
 * modelled as separate optional columns rather than one "amount" because which
 * ones an export supplies varies, and the derivation in `./derive.ts` picks the
 * most exact combination available.
 */
export const DOCUMENT_FIELDS = [
  "number",
  "documentType",
  "clientName",
  "clientEmail",
  "issueDate",
  "dueDate",
  "deliveryDate",
  "currency",
  "status",
  "description",
  "netTotal",
  "discountTotal",
  "taxTotal",
  "taxRatePercent",
  "total",
  "amountPaid",
  "paidDate",
  "paymentMethod",
  "reference",
  "notes",
] as const;

export type DocumentField = (typeof DOCUMENT_FIELDS)[number];

export type MigrationField = ClientField | DocumentField;

/* -------------------------------------------------------------------------- */
/* Labels, hints and aliases                                                  */
/* -------------------------------------------------------------------------- */

export interface FieldSpec {
  key: MigrationField;
  label: string;
  /** One line explaining what the column is for, shown under the picker. */
  hint: string;
  required: boolean;
  /** Header spellings that auto-map here. Already normalised. */
  aliases: readonly string[];
}

const CLIENT_SPECS: Record<ClientField, Omit<FieldSpec, "key">> = {
  companyName: {
    label: "Company name",
    hint: "The natural key. A row whose company name is already on file updates it instead of adding a second copy.",
    required: true,
    aliases: ["company", "companyname", "client", "clientname", "name", "business", "customer", "customername", "account"],
  },
  contactPerson: {
    label: "Contact person",
    hint: "Named contact at the client.",
    required: false,
    aliases: ["contact", "contactperson", "contactname", "person", "attention", "attn", "firstname"],
  },
  email: {
    label: "Email",
    hint: "Also a natural key: an email match wins over a name match.",
    required: false,
    aliases: ["email", "emailaddress", "mail", "contactemail", "clientemail", "billingemail"],
  },
  phone: {
    label: "Phone",
    hint: "",
    required: false,
    aliases: ["phone", "phonenumber", "telephone", "tel", "mobile", "contactphone"],
  },
  website: { label: "Website", hint: "", required: false, aliases: ["website", "web", "url", "homepage"] },
  billingAddressLine1: {
    label: "Address line 1",
    hint: "",
    required: false,
    aliases: ["address", "address1", "addressline1", "street", "billingaddress", "line1", "streetaddress"],
  },
  billingAddressLine2: {
    label: "Address line 2",
    hint: "",
    required: false,
    aliases: ["address2", "addressline2", "line2", "street2"],
  },
  billingCity: { label: "City", hint: "", required: false, aliases: ["city", "town", "billingcity"] },
  billingRegion: {
    label: "Region or county",
    hint: "",
    required: false,
    aliases: ["region", "county", "state", "province", "billingstate"],
  },
  billingPostalCode: {
    label: "Postcode",
    hint: "",
    required: false,
    aliases: ["postcode", "postalcode", "zip", "zipcode", "billingpostcode", "billingzip"],
  },
  billingCountry: {
    label: "Country",
    hint: "Two-letter ISO code, or a country name we recognise.",
    required: false,
    aliases: ["country", "countrycode", "billingcountry"],
  },
  taxNumber: {
    label: "VAT / tax number",
    hint: "",
    required: false,
    aliases: ["vat", "vatnumber", "taxnumber", "taxid", "vatid", "tin", "vatregistration"],
  },
  registrationNumber: {
    label: "Company registration number",
    hint: "",
    required: false,
    aliases: ["registrationnumber", "companynumber", "regno", "companyregistration"],
  },
  currency: {
    label: "Default currency",
    hint: "Three-letter ISO code. Defaults to the account currency.",
    required: false,
    aliases: ["currency", "currencycode", "defaultcurrency"],
  },
  defaultPaymentTermsDays: {
    label: "Payment terms (days)",
    hint: "",
    required: false,
    aliases: ["paymentterms", "terms", "duedays", "paymenttermsdays", "netdays"],
  },
  notes: { label: "Notes", hint: "", required: false, aliases: ["notes", "note", "comment", "comments"] },
};

const DOCUMENT_SPECS: Record<DocumentField, Omit<FieldSpec, "key">> = {
  number: {
    label: "Document number",
    hint: "The natural key, and what invoice-numbering continuity is derived from.",
    required: true,
    aliases: ["number", "invoicenumber", "documentnumber", "invoiceno", "docno", "no", "invoiceid", "reference number", "invoice"],
  },
  documentType: {
    label: "Document type",
    hint: "Invoice, estimate, pro forma, purchase order, delivery note or credit note. Defaults to invoice.",
    required: false,
    aliases: ["type", "documenttype", "doctype", "kind", "category"],
  },
  clientName: {
    label: "Client company name",
    hint: "Matched against the client directory. Every issued document needs a client.",
    required: false,
    aliases: ["client", "clientname", "customer", "customername", "company", "companyname", "billto", "account"],
  },
  clientEmail: {
    label: "Client email",
    hint: "Preferred over the name when both are present.",
    required: false,
    aliases: ["clientemail", "customeremail", "email", "emailaddress", "billtoemail"],
  },
  issueDate: {
    label: "Issue date",
    hint: "Required — it decides which numbering period the document belongs to.",
    required: true,
    aliases: ["issuedate", "date", "invoicedate", "issued", "createddate", "documentdate"],
  },
  dueDate: {
    label: "Due date",
    hint: "What overdue is derived from.",
    required: false,
    aliases: ["duedate", "due", "paymentdue", "datedue", "maturitydate"],
  },
  deliveryDate: {
    label: "Delivery date",
    hint: "",
    required: false,
    aliases: ["deliverydate", "supplydate", "servicedate", "taxpointdate", "taxpoint"],
  },
  currency: {
    label: "Currency",
    hint: "Three-letter ISO code. Defaults to the client's, then the account currency.",
    required: false,
    aliases: ["currency", "currencycode"],
  },
  status: {
    label: "Status",
    hint: "Paid, unpaid, overdue, sent, draft, cancelled, accepted or declined.",
    required: false,
    aliases: ["status", "state", "paymentstatus", "invoicestatus"],
  },
  description: {
    label: "Line description",
    hint: "What the single summary line on the imported document is called. Defaults to the document number.",
    required: false,
    aliases: ["description", "details", "item", "summary", "subject", "linedescription", "service"],
  },
  netTotal: {
    label: "Net total (excluding tax)",
    hint: "The taxable base. Supply this with the tax figure for an exact reproduction.",
    required: false,
    aliases: ["net", "nettotal", "subtotal", "amountnet", "excltax", "excludingvat", "netamount", "totalnet", "amountexcludingtax"],
  },
  discountTotal: {
    label: "Discount total",
    hint: "Cash discount applied before tax.",
    required: false,
    aliases: ["discount", "discounttotal", "discountamount", "totaldiscount"],
  },
  taxTotal: {
    label: "Tax total",
    hint: "The VAT or sales tax charged.",
    required: false,
    aliases: ["tax", "taxtotal", "vat", "vatamount", "taxamount", "salestax", "totalvat", "totaltax"],
  },
  taxRatePercent: {
    label: "Tax rate (%)",
    hint: "Used when the file gives a rate rather than a tax amount.",
    required: false,
    aliases: ["taxrate", "vatrate", "rate", "taxpercent", "vatpercent", "taxratepercent"],
  },
  total: {
    label: "Gross total",
    hint: "Required — the amount the client was actually asked for, including tax.",
    required: true,
    aliases: ["total", "grosstotal", "amount", "totalamount", "grandtotal", "incltax", "includingvat", "totalgross", "amountdue", "invoicetotal"],
  },
  amountPaid: {
    label: "Amount paid",
    hint: "Blank plus a paid status means the whole total was received.",
    required: false,
    aliases: ["paid", "amountpaid", "paidamount", "totalpaid", "received", "amountreceived", "payment"],
  },
  paidDate: {
    label: "Date paid",
    hint: "Defaults to the due date, then the issue date.",
    required: false,
    aliases: ["paiddate", "datepaid", "paymentdate", "settleddate"],
  },
  paymentMethod: {
    label: "Payment method",
    hint: "Bank transfer, card, PayPal, cash, cheque or direct debit.",
    required: false,
    aliases: ["paymentmethod", "method", "paymenttype", "paidby", "paymentmode"],
  },
  reference: {
    label: "Client reference / PO",
    hint: "",
    required: false,
    aliases: ["reference", "poreference", "ponumber", "purchaseorder", "yourreference", "customerreference", "ref"],
  },
  notes: { label: "Notes", hint: "", required: false, aliases: ["notes", "note", "comment", "comments", "memo"] },
};

const SPECS: Record<MigrationDataset, readonly FieldSpec[]> = {
  clients: CLIENT_FIELDS.map((key) => ({ key, ...CLIENT_SPECS[key] })),
  documents: DOCUMENT_FIELDS.map((key) => ({ key, ...DOCUMENT_SPECS[key] })),
};

export function fieldsFor(dataset: MigrationDataset): readonly FieldSpec[] {
  return SPECS[dataset];
}

export function fieldKeysFor(dataset: MigrationDataset): readonly MigrationField[] {
  return dataset === "clients" ? CLIENT_FIELDS : DOCUMENT_FIELDS;
}

export function fieldLabel(dataset: MigrationDataset, key: MigrationField): string {
  return fieldsFor(dataset).find((field) => field.key === key)?.label ?? key;
}

export function isFieldOf(dataset: MigrationDataset, key: string): key is MigrationField {
  return (fieldKeysFor(dataset) as readonly string[]).includes(key);
}

/* -------------------------------------------------------------------------- */
/* Column mapping                                                             */
/* -------------------------------------------------------------------------- */

/** Which column index feeds each field. Absent means "not mapped". */
export type ColumnMapping = Partial<Record<MigrationField, number>>;

/**
 * Best-effort automatic mapping.
 *
 * Two passes, and a column is never claimed twice: an exact match on the field
 * key or its first alias wins over a later alias, so a file carrying both
 * "Company" and "Company number" does not map both onto the company name.
 */
export function guessMapping(
  dataset: MigrationDataset,
  headers: readonly string[],
): ColumnMapping {
  const normalised = headers.map(normaliseHeader);
  const mapping: ColumnMapping = {};
  const taken = new Set<number>();

  const claim = (key: MigrationField, index: number) => {
    mapping[key] = index;
    taken.add(index);
  };

  for (const field of fieldsFor(dataset)) {
    const exact = normalised.findIndex(
      (header, index) =>
        !taken.has(index) &&
        (header === normaliseHeader(field.key) || header === field.aliases[0]),
    );
    if (exact !== -1) claim(field.key, exact);
  }

  for (const field of fieldsFor(dataset)) {
    if (mapping[field.key] !== undefined) continue;
    const match = normalised.findIndex(
      (header, index) => !taken.has(index) && field.aliases.includes(header),
    );
    if (match !== -1) claim(field.key, match);
  }

  return mapping;
}

/** Required fields with no column behind them. */
export function missingRequiredFields(
  dataset: MigrationDataset,
  mapping: ColumnMapping,
): FieldSpec[] {
  return fieldsFor(dataset).filter(
    (field) => field.required && mapping[field.key] === undefined,
  );
}

/** Narrow an untrusted `{ field: index }` record to the dataset's fields. */
export function sanitiseMapping(
  dataset: MigrationDataset,
  raw: Record<string, unknown>,
): ColumnMapping {
  const mapping: ColumnMapping = {};
  for (const key of fieldKeysFor(dataset)) {
    const index = raw[key];
    if (typeof index === "number" && Number.isInteger(index) && index >= 0 && index <= 512) {
      mapping[key] = index;
    }
  }
  return mapping;
}

/** The mapped cells of one row, keyed by field. Unmapped fields are absent. */
export function selectFields(
  dataset: MigrationDataset,
  mapping: ColumnMapping,
  row: readonly string[],
): Partial<Record<MigrationField, string>> {
  const values: Partial<Record<MigrationField, string>> = {};
  for (const key of fieldKeysFor(dataset)) {
    const index = mapping[key];
    if (index === undefined) continue;
    values[key] = row[index] ?? "";
  }
  return values;
}
