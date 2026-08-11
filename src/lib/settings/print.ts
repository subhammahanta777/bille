/**
 * What the configured business and payment details look like *on a document*
 * (§5 — "the information that appears on documents", "so that payment
 * instructions can be embedded on invoices").
 *
 * Pure, so the settings screens can render exactly the block a document will
 * print without a round trip, and so the rules about what to omit are testable
 * rather than tangled into JSX.
 *
 * The governing rule is that an absent field prints nothing at all — never an
 * empty line, never a stray comma, never a label with nothing after it. A
 * business with no second address line must not have a gap where it would be.
 */

export interface BusinessIdentityFields {
  businessName?: string | null;
  legalName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  website?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  taxNumber?: string | null;
  companyRegistrationNumber?: string | null;
  additionalTaxIdentifier?: string | null;
}

function clean(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function lines(...values: (string | null | undefined)[]): string[] {
  return values.map(clean).filter((value) => value !== "");
}

/** The postal address, one line per line, blanks dropped. */
export function businessAddressLines(input: BusinessIdentityFields): string[] {
  // City, region and postcode share a line the way an envelope wants them, but
  // only the parts that exist appear, and the separator follows suit.
  const locality = [clean(input.city), clean(input.region)].filter(Boolean).join(", ");
  const localityLine = [locality, clean(input.postalCode)].filter(Boolean).join("  ");

  return lines(input.addressLine1, input.addressLine2, localityLine, input.country);
}

/** Email, phone and website — the "how to reach us" block. */
export function businessContactLines(input: BusinessIdentityFields): string[] {
  return lines(input.contactEmail, input.contactPhone, input.website);
}

export interface LabelledLine {
  label: string;
  value: string;
}

/**
 * Tax and registration identifiers, labelled. Many jurisdictions require these
 * on the face of an invoice, so they are their own block rather than free text.
 */
export function businessIdentifierLines(input: BusinessIdentityFields): LabelledLine[] {
  const rows: LabelledLine[] = [];
  const vat = clean(input.taxNumber);
  const company = clean(input.companyRegistrationNumber);
  const other = clean(input.additionalTaxIdentifier);

  if (vat) rows.push({ label: "VAT number", value: vat });
  if (company) rows.push({ label: "Company number", value: company });
  if (other) rows.push({ label: "Other identifier", value: other });
  return rows;
}

/**
 * The whole header block, in print order: trading name, the registered name
 * when it differs, address, contact, identifiers.
 */
export function businessHeaderBlock(input: BusinessIdentityFields): {
  name: string;
  legalName: string;
  address: string[];
  contact: string[];
  identifiers: LabelledLine[];
  isEmpty: boolean;
} {
  const name = clean(input.businessName);
  const legal = clean(input.legalName);
  const address = businessAddressLines(input);
  const contact = businessContactLines(input);
  const identifiers = businessIdentifierLines(input);

  return {
    name,
    // Repeating the trading name as the registered name is noise on a document.
    legalName: legal && legal !== name ? legal : "",
    address,
    contact,
    identifiers,
    isEmpty:
      name === "" && address.length === 0 && contact.length === 0 && identifiers.length === 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Payment block                                                              */
/* -------------------------------------------------------------------------- */

export interface PaymentFields {
  bankAccountName?: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankSortCode?: string | null;
  bankIban?: string | null;
  bankBic?: string | null;
  bankAddress?: string | null;
  acceptsBankTransfer?: boolean | null;
  acceptsCard?: boolean | null;
  acceptsPaypal?: boolean | null;
  acceptsCash?: boolean | null;
  acceptsCheque?: boolean | null;
  paypalEmail?: string | null;
  cardPaymentInstructions?: string | null;
  paymentInstructions?: string | null;
}

export const PAYMENT_METHOD_LABELS = {
  acceptsBankTransfer: "Bank transfer",
  acceptsCard: "Card",
  acceptsPaypal: "PayPal",
  acceptsCash: "Cash",
  acceptsCheque: "Cheque",
} as const;

export type PaymentMethodFlag = keyof typeof PAYMENT_METHOD_LABELS;

export const PAYMENT_METHOD_FLAGS: readonly PaymentMethodFlag[] = [
  "acceptsBankTransfer",
  "acceptsCard",
  "acceptsPaypal",
  "acceptsCash",
  "acceptsCheque",
];

/** The methods currently switched on, in a stable order. */
export function acceptedPaymentMethods(input: PaymentFields): string[] {
  return PAYMENT_METHOD_FLAGS.filter((flag) => input[flag] === true).map(
    (flag) => PAYMENT_METHOD_LABELS[flag],
  );
}

/**
 * The bank block, labelled and blank-free.
 *
 * Only printed when bank transfer is an accepted method — a business that takes
 * card only should not have its account number on every invoice it sends.
 */
export function bankDetailLines(input: PaymentFields): LabelledLine[] {
  if (input.acceptsBankTransfer !== true) return [];

  const rows: LabelledLine[] = [];
  const push = (label: string, value: string | null | undefined) => {
    const text = clean(value);
    if (text) rows.push({ label, value: text });
  };

  push("Account name", input.bankAccountName);
  push("Bank", input.bankName);
  push("Account number", input.bankAccountNumber);
  push("Sort code", input.bankSortCode);
  push("IBAN", input.bankIban);
  push("BIC / SWIFT", input.bankBic);
  push("Bank address", input.bankAddress);
  return rows;
}

export interface PaymentBlock {
  methods: string[];
  bank: LabelledLine[];
  paypalEmail: string;
  cardInstructions: string;
  instructions: string;
  /** Nothing at all would print — the page shows a "not configured" state. */
  isEmpty: boolean;
}

/** Everything the payment section of a document would show. */
export function paymentBlock(input: PaymentFields): PaymentBlock {
  const methods = acceptedPaymentMethods(input);
  const bank = bankDetailLines(input);
  const paypalEmail = input.acceptsPaypal === true ? clean(input.paypalEmail) : "";
  const cardInstructions = input.acceptsCard === true ? clean(input.cardPaymentInstructions) : "";
  const instructions = clean(input.paymentInstructions);

  return {
    methods,
    bank,
    paypalEmail,
    cardInstructions,
    instructions,
    isEmpty:
      methods.length === 0 &&
      bank.length === 0 &&
      paypalEmail === "" &&
      cardInstructions === "" &&
      instructions === "",
  };
}

/**
 * Configuration a switched-on method is still missing, phrased as a warning.
 *
 * Finvoyce never asks for gateway credentials — §5 is explicit that "where
 * sensitive financial credentials are involved, the user must enter these
 * themselves" — so the only thing it can check is whether the *instructions* a
 * client needs in order to pay are actually present.
 */
export function paymentConfigurationWarnings(input: PaymentFields): string[] {
  const warnings: string[] = [];

  if (input.acceptsBankTransfer === true && bankDetailLines(input).length === 0) {
    warnings.push("Bank transfer is switched on but no account details are saved.");
  }
  if (input.acceptsPaypal === true && clean(input.paypalEmail) === "") {
    warnings.push("PayPal is switched on but no PayPal address is saved.");
  }
  if (input.acceptsCard === true && clean(input.cardPaymentInstructions) === "") {
    warnings.push("Card is switched on but no card payment instructions are saved.");
  }
  if (acceptedPaymentMethods(input).length === 0) {
    warnings.push("No payment method is switched on, so documents will not say how to pay.");
  }
  return warnings;
}
