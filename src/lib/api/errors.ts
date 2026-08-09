/**
 * Consistent JSON error shape for every `/api/v1/**` response.
 *
 * One envelope — `{ error: { code, message, details? } }` — so a client
 * integrating against this API never has to branch on which endpoint failed to
 * find out what went wrong. `code` is a stable machine-readable slug; `message`
 * is written for the developer reading their own logs, never for an end user.
 */

import { NextResponse } from "next/server";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function apiError(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): NextResponse<ApiErrorBody> {
  return NextResponse.json({ error: { code, message, details } }, { status });
}

export const notFound = (message = "Not found.") => apiError(404, "not_found", message);
export const badRequest = (message: string, details?: unknown) =>
  apiError(400, "bad_request", message, details);
export const unauthorized = (message = "A valid API token is required.") =>
  apiError(401, "unauthorized", message);
export const forbidden = (message = "This token's scopes do not allow that.") =>
  apiError(403, "forbidden", message);
export const conflict = (message: string) => apiError(409, "conflict", message);
export const tooManyRequests = (retryAfterSeconds: number) => {
  const response = apiError(
    429,
    "rate_limited",
    "Too many requests. Slow down and try again shortly.",
  );
  response.headers.set("retry-after", String(retryAfterSeconds));
  return response;
};
export const serverError = (message = "Something went wrong processing that request.") =>
  apiError(500, "server_error", message);
