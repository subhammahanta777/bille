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
  /**
   * **No longer used by this application.** Background work moved off BullMQ
   * to `/api/cron` + Postgres (see `@/lib/email/queue`), so nothing opens a
   * Redis connection any more.
   *
   * It stays declared, and optional, for exactly one reason:
   * `@/lib/public-links/token.ts` derives the public-link signing secret from
   * `DATABASE_URL` + `REDIS_URL` when `PUBLIC_LINK_SECRET` is unset. Dropping
   * the variable from a deployment that relied on that derivation would change
   * the secret and **invalidate every live `/pay/<token>` link already sent to
   * a client**.
   *
   * To retire it safely: set `PUBLIC_LINK_SECRET` explicitly first, confirm
   * links still resolve, and only then remove `REDIS_URL`. Leaving it set is
   * harmless — nothing connects to it.
   */
  REDIS_URL: connectionString(["redis", "rediss"], "REDIS_URL").optional(),
  /**
   * Shared secret for `POST /api/cron`, the single scheduled tick that drives
   * recurring invoice generation, payment reminders and the email outbox
   * drain. Unset means the route answers 404 and **no background work ever
   * runs** — generate a long random value (32+ bytes) and point a scheduler at
   * the route hourly. Minimum 16 characters, enforced at the route.
   */
  CRON_SECRET: z.string().optional(),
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
  /**
   * Google OAuth client credentials. Both optional and both required together:
   * "Sign in with Google" is an entirely absent feature when either is unset —
   * the button is not rendered and `/api/auth/google/*` answers 404 — rather
   * than a button that leads to a 500. Use `googleSsoConfigured()` below to ask.
   */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /**
   * Stripe billing. All three optional and only useful together: with any of
   * them unset, billing is *absent* — the free-tier cap is shown and nudged but
   * never enforced (nobody can be blocked from a feature they have no way to
   * pay for), the checkout route 404s, and the webhook rejects. Set all three
   * and the paywall activates. `STRIPE_PRICE_ID` is the recurring $1 price;
   * `STRIPE_WEBHOOK_SECRET` verifies the webhook signature.
   */
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_PRICE_ID: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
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

/**
 * Whether Google SSO is wired up. The one place that decides it, so the button
 * and the routes can never disagree — a rendered button whose route 404s is
 * worse than no button.
 *
 * Server-side only, like everything else here: call it in a Server Component
 * and pass the boolean down as a prop.
 */
export function googleSsoConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

/**
 * Whether Stripe billing is wired up. When false the free-tier cap is a nudge,
 * not a wall — the pricing exists to be seen and the upgrade button explains it
 * is not live yet, but no account is ever blocked from issuing. Guard every
 * enforcement and every Stripe call with this.
 */
export function billingEnabled(): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_ID && env.STRIPE_WEBHOOK_SECRET);
}
