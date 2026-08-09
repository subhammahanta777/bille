/**
 * `GET /api/v1/openapi.json` — the API's machine-readable description.
 *
 * No authentication: an OpenAPI document is what a developer fetches *before*
 * they have a token, and it contains no account data — only the shape of the
 * API itself.
 */

import { NextResponse } from "next/server";

import { env } from "@/env";
import { buildOpenApiDocument } from "@/lib/api/openapi";

export const dynamic = "force-static";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(buildOpenApiDocument(env.APP_URL));
}
