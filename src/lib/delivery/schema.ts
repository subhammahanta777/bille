import { z } from "zod";

export const sendDocumentInputSchema = z.object({
  documentId: z.string().uuid(),
  subject: z.string().trim().min(1, "Write a subject line.").max(200, "Keep the subject under 200 characters."),
  // Capped at the "document_delivery" email template's own `message` limit
  // (src/lib/email/templates/index.ts) so a longer message never fails
  // template validation after the document has already been issued.
  body: z.string().trim().min(1, "Write a message.").max(4000, "That message is too long."),
});

export type SendDocumentInput = z.infer<typeof sendDocumentInputSchema>;

export interface SendDocumentFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export const emptySendDocumentFormState: SendDocumentFormState = { status: "idle" };
