import { z } from "zod";

/**
 * Validated environment. Importing this from client code is a bug — the guard
 * below turns that into a loud failure rather than a silent `undefined`.
 *
 * Deliberately does not import `server-only`: that package throws under plain
 * Node, which would break the CLI scripts (seed, workers, drizzle-kit) that
 * legitimately need these values.
 */
if (typeof window !== "undefined") {
  throw new Error("src/env.ts was imported from the browser. Keep it server-side.");
}

const connectionString = (protocols: readonly string[], label: string) =>
  z.string().refine((value) => protocols.some((p) => value.startsWith(`${p}://`)), {
    message: `${label} must start with ${protocols.map((p) => `${p}://`).join(" or ")}`,
  });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: connectionString(["postgres", "postgresql"], "DATABASE_URL"),
  REDIS_URL: connectionString(["redis", "rediss"], "REDIS_URL"),
  /** Absolute origin used to build links in emails and PDFs. */
  APP_URL: z.string().default("http://localhost:3000"),
  /**
   * How many trusted reverse-proxy hops sit in front of the app, i.e. how many
   * entries at the *right* end of `X-Forwarded-For` were written by
   * infrastructure we control rather than by the client. The client-facing IP
   * used to key the auth throttles is read that many positions from the right,
   * so a forged `X-Forwarded-For:` the client prepends never becomes the key.
   *
   * Default 1 matches a single edge proxy (Render, a bare nginx). Set to 0 for
   * a direct-to-Node deployment where the header is entirely untrusted, or to
   * the real hop count behind a deeper chain (e.g. Cloudflare in front of
   * Render → 2). Getting this wrong under-counts, not over-trusts: too-low a
   * value keys on a proxy IP (throttles a whole hop together — safe), too-high
   * a value reaches into client-forgeable territory (the bug this fixes).
   */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  /**
   * Resend API key. When set, outbound mail goes over Resend's HTTPS API
   * instead of SMTP — required on hosts (Render, most PaaS) that block
   * outbound SMTP ports, where nodemailer just times out. The `from` address
   * still comes from the SMTP/system config, so it must be a domain verified
   * in Resend.
   */
  RESEND_API_KEY: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(
      `Invalid environment variables:\n${details}\n\nCopy .env.example to .env.local and fill in the values.`,
    );
  }

  return parsed.data;
}

export const env = loadEnv();
