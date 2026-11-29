import "server-only";
import { readFromBackend } from "./backend-proxy";
import { isShareLink, type ShareLink } from "./share";

export async function shareLinksFor(accessToken: string, versionId: string): Promise<ShareLink[]> {
  const body = await readFromBackend(`/shares/${versionId}`, accessToken);
  return Array.isArray(body) ? body.filter(isShareLink) : [];
}
