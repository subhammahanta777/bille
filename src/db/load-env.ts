/**
 * Loads `.env.local` (then `.env`) into `process.env` for code that runs
 * *outside* Next.js — drizzle-kit, the seed script, BullMQ workers. Next.js
 * does this itself, so nothing under `src/app` should import this module.
 *
 * Import it FIRST, before anything that reaches `src/env.ts`; ESM evaluates
 * imports in declaration order, which is what makes that ordering reliable.
 */
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });
