import "server-only";

/**
 * Where email state lives on disk, and how those directories are kept out of
 * git without editing the repository's own `.gitignore`.
 *
 * Two directories, both created on demand:
 *
 *   `.mail/`     the development mailbox — `.eml` files and HTML previews.
 *   `.secrets/`  one SMTP credential file per business, mode 0600 inside a
 *                0700 directory — `smtp.<businessId>.json`, since each
 *                business sends as itself and must not be able to read (or
 *                overwrite) another business's transport credentials.
 *
 * Each gets a `.gitignore` containing `*` the first time it is created, so the
 * directory ignores itself and its contents. A nested `.gitignore` that ignores
 * everything including itself is the standard idiom for exactly this, and it
 * means a credential can never be committed by an operator who has not read
 * this file.
 *
 * Both locations are overridable — `MAIL_DIR` and `MAIL_SECRETS_DIR` — because a
 * container will want them on a mounted volume rather than inside the image.
 */

import { constants } from "node:fs";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/** Ignores everything in the directory, including this file itself. */
const SELF_IGNORE = "*\n";

function resolveDir(override: string | undefined, fallback: string): string {
  const value = (override ?? "").trim();
  // Both calls resolve a runtime-only filesystem path (an env var, or cwd +
  // a literal) — nothing here is ever bundled data, so there is nothing for
  // Turbopack to trace. Without the ignore comment, a production build fails
  // outright: "path.resolve" with a non-literal argument that Turbopack
  // cannot statically analyze is a hard error, not a warning, wherever this
  // module is reachable from an entry point it traces — which now includes
  // `instrumentation.ts` since that file was moved to its correct location.
  if (value !== "") return path.resolve(/* turbopackIgnore: true */ value);
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), fallback);
}

export function mailboxDir(): string {
  return resolveDir(process.env.MAIL_DIR, ".mail");
}

export function secretsDir(): string {
  return resolveDir(process.env.MAIL_SECRETS_DIR, ".secrets");
}

/** One credential file per tenant — `businessId` is never optional here. */
export function smtpConfigPath(businessId: string): string {
  return path.join(secretsDir(), `smtp.${businessId}.json`);
}

/** Creates the directory if needed and drops the self-ignoring `.gitignore`. */
export async function ensureDir(dir: string, mode: number): Promise<string> {
  await mkdir(dir, { recursive: true, mode });

  const ignorePath = path.join(dir, ".gitignore");
  try {
    await access(ignorePath, constants.F_OK);
  } catch {
    await writeFile(ignorePath, SELF_IGNORE, { encoding: "utf8", mode: 0o600 });
  }

  return dir;
}

/** The development mailbox directory, created if this is the first write. */
export async function ensureMailboxDir(): Promise<string> {
  return ensureDir(mailboxDir(), 0o700);
}

/** The credential directory. 0700: nobody else on the host reads this. */
export async function ensureSecretsDir(): Promise<string> {
  return ensureDir(secretsDir(), 0o700);
}
