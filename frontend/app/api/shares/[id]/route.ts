import { authenticatedSession, sameOriginRoute } from "@/lib/auth-server";
import { bearer, forwardToBackend } from "@/lib/backend-proxy";

/** `id` is a version id when listing, and a link id when revoking. */
export const GET = sameOriginRoute(async (request, context: { params: Promise<{ id: string }> }) =>
  forwardToBackend(request, `/shares/${encodeURIComponent((await context.params).id)}`,
    bearer((await authenticatedSession()).accessToken)));

export const DELETE = sameOriginRoute(async (request, context: { params: Promise<{ id: string }> }) =>
  forwardToBackend(request, `/shares/${encodeURIComponent((await context.params).id)}`,
    bearer((await authenticatedSession()).accessToken)));
