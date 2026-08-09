/**
 * `nodemailer/lib/mail-composer` ships no types of its own, and `@types/nodemailer`
 * (pinned to the v8 API surface) does not declare this subpath either. The
 * class itself is stable across both major versions — this is the minimal
 * shape `mailbox.ts` actually calls.
 */
declare module "nodemailer/lib/mail-composer" {
  import type { SendMailOptions } from "nodemailer";

  interface CompiledMessage {
    build(callback: (error: Error | null, message: Buffer) => void): void;
  }

  class MailComposer {
    constructor(mail: SendMailOptions);
    compile(): CompiledMessage;
  }

  export = MailComposer;
}
