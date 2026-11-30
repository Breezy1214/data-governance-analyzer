import type { Metadata } from "next";
import { ObligationsView, RecommendationsView, ScoreBreakdown } from "@/components/AssessmentResultView";
import { LocalTime } from "@/components/LocalTime";
import { readFromBackend } from "@/lib/backend-proxy";
import { toSharedAssessment } from "@/lib/share";

export const metadata: Metadata = {
  title: "Shared assessment · Data Governance Readiness Analyzer",
  robots: { index: false, follow: false, nocache: true },
};

export default async function SharedAssessmentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const shared = toSharedAssessment(await readFromBackend(`/shared/${encodeURIComponent(token)}`));

  if (!shared) {
    return (
      <main className="app shared-page">
        <div className="step-panel">
          <h1>This link no longer works</h1>
          <p>Ask the person who shared it for a new link.</p>
        </div>
      </main>
    );
  }

  const { input, result, version, savedAt, expiresAt } = shared;
  return (
    <main className="app shared-page">
      <div className="step-panel risk-result" data-risk={result.level.toLowerCase()}>
        <p className="sample-note">
          Shared assessment · version {version} · saved <LocalTime value={savedAt} /> · link expires <LocalTime value={expiresAt} />
        </p>
        <h1>The proposed use case is <em>{result.level.toLowerCase()} risk.</em></h1>

        <ScoreBreakdown result={result} />
        <ObligationsView input={input} result={result} />

        <RecommendationsView recommendations={result.recommendations} />
      </div>
      <footer>Decision support, not legal advice.</footer>
    </main>
  );
}
