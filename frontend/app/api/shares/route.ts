import { authenticatedSession, sameOriginRoute } from "@/lib/auth-server";
import { bearer, forwardToBackend } from "@/lib/backend-proxy";

export const POST = sameOriginRoute(async (request) =>
  forwardToBackend(request, "/shares", bearer((await authenticatedSession()).accessToken)));
