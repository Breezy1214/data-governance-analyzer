"use client";

import Link from "next/link";

export default function PortfolioError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="auth-page">
      <header className="auth-heading"><h1 role="alert">The portfolio is unavailable</h1></header>
      <div className="actions">
        <Link href="/assessments">My assessments</Link>
        <button className="primary" type="button" onClick={() => retry()}>Try again</button>
      </div>
    </main>
  );
}
