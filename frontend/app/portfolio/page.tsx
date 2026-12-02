import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/Icons";
import { PortfolioDashboard } from "@/components/PortfolioDashboard";
import { RegisterShell } from "@/components/RegisterShell";
import { loadPortfolio } from "@/lib/portfolio-server";
import { signedInRead } from "@/lib/register-page";
import { reviewWorkspaces } from "@/lib/review-server";

export const metadata: Metadata = {
  title: "Portfolio dashboard · Data Governance Readiness Analyzer",
};

export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string | string[] }>;
}) {
  const { workspace } = await searchParams;
  const { session, data } = await signedInRead(async (token) => {
    const workspaces = (await reviewWorkspaces(token)).filter(
      (w) => w.role === "reviewer" || w.role === "admin",
    );
    const selected =
      workspace === undefined
        ? workspaces[0]
        : workspaces.find((w) => w.id === workspace);
    if (workspace !== undefined && !selected) notFound();
    return {
      workspaces,
      portfolio: selected
        ? { workspace: selected, snapshot: await loadPortfolio(selected.id, token) }
        : null,
    };
  });
  const selectedId = data.portfolio?.workspace.id;
  return (
    <RegisterShell
      email={session.user.email}
      section="Portfolio"
      current="/portfolio"
      title="Assessment portfolio"
      intro={data.portfolio?.workspace.name}
    >
      <div className="step-panel">
        {data.workspaces.length > 1 && (
          <nav className="portfolio-workspaces" aria-label="Portfolio workspace">
            {data.workspaces.map((w) => (
              <Link
                key={w.id}
                className={w.id === selectedId ? "primary" : "secondary"}
                aria-current={w.id === selectedId ? "page" : undefined}
                href={`/portfolio?workspace=${encodeURIComponent(w.id)}`}
              >
                {w.name}
              </Link>
            ))}
          </nav>
        )}
        {data.portfolio ? (
          <PortfolioDashboard key={data.portfolio.workspace.id} snapshot={data.portfolio.snapshot} />
        ) : (
          <div className="card register-empty">
            <span className="empty-icon"><Icon name="grid" size={24} /></span>
            <h2>No portfolio workspace available</h2>
            <p>You need a reviewer or admin role in a workspace.</p>
            <div className="actions">
              <Link className="primary" href="/reviews">Manage workspaces</Link>
              <Link className="secondary" href="/demo/portfolio">Demo portfolio</Link>
            </div>
          </div>
        )}
      </div>
    </RegisterShell>
  );
}
