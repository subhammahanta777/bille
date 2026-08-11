/**
 * The OpenAPI description served at `GET /api/v1/openapi.json`.
 *
 * Hand-written rather than generated from the zod schemas: this codebase has no
 * zod-to-JSON-Schema dependency installed and this build may not add one (see
 * the project's dependency rule), and the request/response shapes are simple
 * enough that a generator would not earn its keep. Kept as one function
 * returning a plain object — not YAML on disk — so it can never drift from
 * `API_SCOPES` or the route list below it.
 */

import { API_SCOPES, API_SCOPE_LABELS } from "./scopes";

const money = {
  type: "object",
  properties: {
    amount: { type: "string", description: "Major-unit decimal, e.g. \"1234.50\"." },
    minorUnits: { type: "integer", description: "The exact integer this app stores." },
    currency: { type: "string", example: "GBP" },
  },
  required: ["amount", "minorUnits", "currency"],
} as const;

const errorSchema = {
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { type: "string" },
        message: { type: "string" },
        details: {},
      },
      required: ["code", "message"],
    },
  },
  required: ["error"],
} as const;

const bearerAuth: Record<string, string[]> = { bearerAuth: [] };

function errorResponse(description: string) {
  return { description, content: { "application/json": { schema: errorSchema } } };
}

export function buildOpenApiDocument(baseUrl: string): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: "Finvoyce API",
      version: "1.0.0",
      description:
        "REST API for external systems and online stores to read the client directory and " +
        "product catalogue, and to raise documents (invoices, estimates and the rest) and " +
        "record payments against them. Authenticate with a bearer API token created by the " +
        "account owner (`POST /api/v1/tokens`). Every token carries an explicit set of scopes, " +
        "listed below, each named after the underlying RBAC permission it grants.",
    },
    servers: [{ url: `${baseUrl}/api/v1` }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "bille_live_…",
          description: "An API token minted by `POST /api/v1/tokens` (owner session required).",
        },
      },
      schemas: {
        Money: money,
        Error: errorSchema,
        Client: {
          type: "object",
          description: "A row from the client directory.",
          properties: {
            id: { type: "string", format: "uuid" },
            companyName: { type: "string" },
            contactPerson: { type: "string", nullable: true },
            email: { type: "string", nullable: true },
            phone: { type: "string", nullable: true },
            currency: { type: "string" },
            isArchived: { type: "boolean" },
          },
        },
        Product: {
          type: "object",
          description: "A catalogue entry.",
          properties: {
            id: { type: "string", format: "uuid" },
            name: { type: "string" },
            sku: { type: "string", nullable: true },
            defaultUnit: { type: "string" },
            defaultUnitPrice: { type: "integer", description: "Minor units." },
            currency: { type: "string" },
            defaultTaxRatePercent: { type: "string" },
            isArchived: { type: "boolean" },
          },
        },
        DocumentSummary: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            documentType: {
              type: "string",
              enum: ["invoice", "estimate", "pro_forma", "purchase_order", "delivery_note", "credit_note"],
            },
            status: { type: "string" },
            number: { type: "string", nullable: true },
            clientId: { type: "string", format: "uuid", nullable: true },
            issueDate: { type: "string", format: "date" },
            dueDate: { type: "string", format: "date", nullable: true },
            currency: { type: "string" },
            total: money,
          },
        },
        DocumentCreateInput: {
          type: "object",
          required: ["documentType", "issueDate", "currency", "lines"],
          properties: {
            documentType: {
              type: "string",
              enum: ["invoice", "estimate", "pro_forma", "purchase_order", "delivery_note"],
              description: "credit_note is raised by conversion from an invoice, not this endpoint.",
            },
            clientId: { type: "string", format: "uuid", nullable: true },
            issueDate: { type: "string", format: "date" },
            deliveryDate: { type: "string", format: "date" },
            dueDate: { type: "string", format: "date" },
            currency: { type: "string", example: "GBP" },
            reference: { type: "string" },
            notes: { type: "string" },
            footerText: { type: "string" },
            paymentInstructions: { type: "string" },
            depositPercent: { type: "string" },
            issue: {
              type: "boolean",
              default: false,
              description: "When true, allocates the document's number and issues it immediately.",
            },
            lines: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                required: ["description", "quantity", "unitPrice"],
                properties: {
                  productId: { type: "string", format: "uuid" },
                  description: { type: "string" },
                  quantity: { type: "string", example: "2.5" },
                  unit: { type: "string" },
                  unitPrice: { type: "string", example: "120.00" },
                  discountPercent: { type: "string", example: "10" },
                  taxRatePercent: { type: "string", example: "20" },
                },
              },
            },
          },
        },
        Payment: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            documentId: { type: "string", format: "uuid" },
            amount: { type: "integer" },
            currency: { type: "string" },
            paidAt: { type: "string", format: "date-time" },
            method: {
              type: "string",
              enum: ["bank_transfer", "card", "paypal", "cash", "cheque", "direct_debit", "other"],
            },
            reference: { type: "string", nullable: true },
            notes: { type: "string", nullable: true },
          },
        },
        PaymentCreateInput: {
          type: "object",
          required: ["documentId", "amount", "paidAt", "method"],
          properties: {
            documentId: { type: "string", format: "uuid" },
            amount: { type: "string", example: "1200.00", description: "Major units received." },
            paidAt: { type: "string", format: "date" },
            method: {
              type: "string",
              enum: ["bank_transfer", "card", "paypal", "cash", "cheque", "direct_debit", "other"],
            },
            reference: { type: "string" },
            notes: { type: "string" },
          },
        },
      },
    },
    security: [bearerAuth],
    "x-scopes": Object.fromEntries(API_SCOPES.map((scope) => [scope, API_SCOPE_LABELS[scope]])),
    paths: {
      "/clients": {
        get: {
          summary: "List clients",
          "x-scope": "manage_clients",
          parameters: [
            { name: "search", in: "query", schema: { type: "string" } },
            { name: "archived", in: "query", schema: { type: "boolean" } },
            { name: "limit", in: "query", schema: { type: "integer", maximum: 100 } },
            { name: "offset", in: "query", schema: { type: "integer" } },
          ],
          responses: {
            "200": { description: "A page of clients." },
            "401": errorResponse("Missing or invalid token."),
            "403": errorResponse("Token lacks the manage_clients scope."),
          },
        },
        post: {
          summary: "Create a client",
          "x-scope": "manage_clients",
          responses: {
            "201": { description: "The created client." },
            "400": errorResponse("Validation failed."),
          },
        },
      },
      "/clients/{id}": {
        get: { summary: "Get a client", "x-scope": "manage_clients", responses: { "200": {}, "404": errorResponse("Unknown client.") } },
        patch: { summary: "Replace a client's editable fields", "x-scope": "manage_clients", responses: { "200": {}, "400": errorResponse("Validation failed."), "404": errorResponse("Unknown client.") } },
        delete: { summary: "Archive a client", "x-scope": "manage_clients", responses: { "204": { description: "Archived." }, "404": errorResponse("Unknown client.") } },
      },
      "/products": {
        get: { summary: "List products", "x-scope": "manage_products", responses: { "200": {} } },
        post: { summary: "Create a product", "x-scope": "manage_products", responses: { "201": {}, "400": errorResponse("Validation failed.") } },
      },
      "/products/{id}": {
        get: { summary: "Get a product", "x-scope": "manage_products", responses: { "200": {}, "404": errorResponse("Unknown product.") } },
        patch: { summary: "Replace a product's editable fields", "x-scope": "manage_products", responses: { "200": {}, "400": errorResponse("Validation failed.") } },
        delete: { summary: "Archive a product", "x-scope": "manage_products", responses: { "204": {}, "404": errorResponse("Unknown product.") } },
      },
      "/documents": {
        get: {
          summary: "List documents",
          "x-scope": "view_document",
          parameters: [
            { name: "documentType", in: "query", schema: { type: "string" } },
            { name: "status", in: "query", schema: { type: "string" } },
            { name: "clientId", in: "query", schema: { type: "string", format: "uuid" } },
            { name: "limit", in: "query", schema: { type: "integer" } },
            { name: "offset", in: "query", schema: { type: "integer" } },
          ],
          responses: { "200": {} },
        },
        post: {
          summary: "Create a document (draft, or issued immediately with issue: true)",
          "x-scope": "create_document",
          requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/DocumentCreateInput" } } } },
          responses: { "201": {}, "400": errorResponse("Validation failed.") },
        },
      },
      "/documents/{id}": {
        get: { summary: "Get a document with its lines", "x-scope": "view_document", responses: { "200": {}, "404": errorResponse("Unknown document.") } },
      },
      "/documents/{id}/issue": {
        post: {
          summary: "Issue a draft: allocates its number and moves it out of draft",
          "x-scope": "send_document",
          responses: { "200": {}, "404": errorResponse("Unknown document."), "409": errorResponse("Document has no client, or is not a draft.") },
        },
      },
      "/documents/{id}/payments": {
        get: { summary: "List payments recorded against a document", "x-scope": "manage_payments", responses: { "200": {} } },
        post: {
          summary: "Record a payment; the document's status is re-derived from the ledger",
          "x-scope": "manage_payments",
          requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/PaymentCreateInput" } } } },
          responses: { "201": {}, "400": errorResponse("Validation failed.") },
        },
      },
      "/tokens": {
        get: { summary: "List API tokens (owner session, not a bearer token)", responses: { "200": {} } },
        post: { summary: "Create an API token (owner session, not a bearer token)", responses: { "201": { description: "Includes the raw token — shown once." } } },
      },
      "/tokens/{id}": {
        delete: { summary: "Revoke an API token (owner session)", responses: { "204": {} } },
      },
      "/integrations/xero/status": {
        get: { summary: "Whether Xero is configured and connected (owner session)", responses: { "200": {} } },
      },
      "/integrations/xero/sync": {
        post: { summary: "Sync one invoice (or all pending) to Xero (owner session)", responses: { "200": {} } },
      },
    },
  };
}
