import "server-only";
import { readFromBackend } from "./backend-proxy";
import { isShareLink, type ShareLink } from "./share";

/**
 * The owner's own share links for a version. Server-only, like the review context:
 * it needs the access token, and nothing about links belongs in a client bundle.
 */
export async function shareLinksFor(accessToken: string, versionId: string): Promise<ShareLink[]> {
  const body = await readFromBackend(`/shares/${versionId}`, accessToken);
  return Array.isArray(body) ? body.filter(isShareLink) : [];
}
