import { requireOwner } from "@/lib/auth";
import { isAuthorizationError } from "@/lib/auth/rbac";
import { forbidden, notFound } from "@/lib/api/errors";
import { revokeApiToken } from "@/lib/api/token-store";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: RouteContext<"/api/v1/tokens/[id]">,
): Promise<Response> {
  let user;
  try {
    user = await requireOwner();
  } catch (error) {
    if (isAuthorizationError(error)) return forbidden(error.message);
    throw error;
  }

  const { id } = await context.params;
  const revoked = await revokeApiToken(id, user.businessId);
  if (!revoked) return notFound("That token could not be found.");
  return new Response(null, { status: 204 });
}
