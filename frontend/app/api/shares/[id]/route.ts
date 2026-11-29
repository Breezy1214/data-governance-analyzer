import { authenticatedSession, sameOriginRoute } from "@/lib/auth-server";
import { bearer, forwardToBackend } from "@/lib/backend-proxy";

export const DELETE = sameOriginRoute(async (request, context: { params: Promise<{ id: string }> }) =>
  forwardToBackend(request, `/shares/${encodeURIComponent((await context.params).id)}`,
    bearer((await authenticatedSession()).accessToken)));
