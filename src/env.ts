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
