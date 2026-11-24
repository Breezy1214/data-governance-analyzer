import "server-only";
import { notFound } from "next/navigation";
import { readFromBackend } from "./backend-proxy";
import type { PortfolioSnapshot } from "./portfolio";

export async function loadPortfolio(
  workspaceId: string,
  token: string,
): Promise<PortfolioSnapshot> {
  const data = await readFromBackend(
    `/portfolio/${encodeURIComponent(workspaceId)}`,
    token,
  );
  if (!data) notFound();
  // FastAPI's response model defines this contract; failed reads never fall back to fictional data.
  return data as PortfolioSnapshot;
}
