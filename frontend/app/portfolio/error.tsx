"use client";
import Link from "next/link";

export default function PortfolioError({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main className="auth-page">
      <h1>The portfolio could not be loaded</h1>
      <p role="alert">
        Please try again. Your saved assessments have not changed.
      </p>
      <div className="actions">
        <button className="primary" onClick={retry}>
          Try again
        </button>
        <Link href="/assessments">My assessments</Link>
      </div>
    </main>
  );
}
