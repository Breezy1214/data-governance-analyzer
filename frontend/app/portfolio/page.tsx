import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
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
  return (
    <RegisterShell
      email={session.user.email}
      section="Portfolio"
      current="/portfolio"
      title="Assessment portfolio"
      intro="A workspace-wide view of shared assessments, changing risks, and the next reviews to plan."
    >
      <nav className="portfolio-workspaces" aria-label="Portfolio workspace">
        {data.workspaces.map((w) => (
          <Link
            key={w.id}
            className={data.portfolio?.workspace.id === w.id ? "primary" : "secondary"}
            aria-current={data.portfolio?.workspace.id === w.id ? "page" : undefined}
            href={`/portfolio?workspace=${encodeURIComponent(w.id)}`}
          >
            {w.name}
          </Link>
        ))}
      </nav>
      {data.portfolio ? (
        <>
          <p>
            Workspace: <strong>{data.portfolio.workspace.name}</strong>. Private drafts
            are excluded. Each project shows its latest version shared here.
          </p>
          <PortfolioDashboard
            key={data.portfolio.workspace.id}
            snapshot={data.portfolio.snapshot}
          />
        </>
      ) : (
        <div className="card">
          <h2>No portfolio workspace available</h2>
          <p>
            Portfolio access requires a reviewer or admin role. Create a
            workspace or ask its admin to add you.
          </p>
          <Link href="/reviews">Manage workspace membership</Link>
        </div>
      )}
      <p>
        <Link href="/demo/portfolio">Explore a fictional demo portfolio</Link>
      </p>
    </RegisterShell>
  );
}
