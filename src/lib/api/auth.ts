import "server-only";

/**
 * Bearer-token authentication for `/api/v1/**`.
 *
 * Deliberately independent of `src/lib/auth/session.ts`: that module reads the
 * session *cookie*, which an external system calling this API over HTTP simply
 * does not send. A request here carries `Authorization: Bearer <token>`
 * instead, and authority comes from the token's own scopes (chosen by the owner
 * at creation — see `token-store.ts`), not from re-deriving a user's RBAC role.
 * `requireApiAuth` is the one function every `/api/v1/**` route opens with.
 */

import { findActiveApiTokenByHash, touchApiToken, type ApiTokenRecord } from "./token-store";
import { hashApiToken, looksLikeApiToken } from "./tokens";
import { consumeApiRequest } from "./rate-limit";
import { unauthorized, forbidden, tooManyRequests } from "./errors";
import { isApiScope, type ApiScope } from "./scopes";
import type { NextResponse } from "next/server";
import type { ApiErrorBody } from "./errors";

export interface ApiAuthContext {
  tokenId: string;
  tokenName: string;
  scopes: ApiScope[];
  /** The user who created this token, credited on every audit entry the request writes. */
  userId: string | null;
  /** The business this token was issued for. Every query a route makes must filter by this. */
  businessId: string;
}

export type ApiAuthResult =
  | { ok: true; auth: ApiAuthContext }
  | { ok: false; response: NextResponse<ApiErrorBody> };

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

function toContext(record: ApiTokenRecord): ApiAuthContext {
  return {
    tokenId: record.id,
    tokenName: record.name,
    scopes: record.scopes.filter(isApiScope),
    userId: record.createdByUserId,
    businessId: record.businessId,
  };
}

/** Authenticates the request and applies its per-token rate limit. */
export async function authenticateApiRequest(request: Request): Promise<ApiAuthResult> {
  const token = bearerToken(request);
  if (!token || !looksLikeApiToken(token)) {
    return { ok: false, response: unauthorized("Send `Authorization: Bearer <token>`.") };
  }

  const record = await findActiveApiTokenByHash(hashApiToken(token));
  if (!record) {
    return { ok: false, response: unauthorized("That API token is unknown or has been revoked.") };
  }

  const limit = consumeApiRequest(record.id);
  if (!limit.allowed) {
    return { ok: false, response: tooManyRequests(limit.retryAfterSeconds) };
  }

  void touchApiToken(record.id);

  return { ok: true, auth: toContext(record) };
}

/** `null` when the scope is present; otherwise the 403 response to return. */
export function requireScope(
  auth: ApiAuthContext,
  scope: ApiScope,
): NextResponse<ApiErrorBody> | null {
  if (auth.scopes.includes(scope)) return null;
  return forbidden(`This token does not have the "${scope}" scope.`);
}
