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
          <p className="lede">
            A shared assessment link expires, and the person who shared it can withdraw it
            at any time. Ask them for a new link if you still need to read the assessment.
          </p>
        </div>
      </main>
    );
  }

  const { input, result, version, savedAt, expiresAt } = shared;
  return (
    <main className="app shared-page">
      <div className="step-panel risk-result" data-risk={result.level.toLowerCase()}>
        <p className="sample-note">
          Read-only shared assessment · version {version} · saved <LocalTime value={savedAt} />.
          This link stops working on <LocalTime value={expiresAt} />. Nothing here can be changed.
        </p>
        <h1>The proposed use case is <em>{result.level.toLowerCase()} risk.</em></h1>

        <ScoreBreakdown result={result} />
        <ObligationsView input={input} result={result} />

        <RecommendationsView recommendations={result.recommendations} />

        <p className="method-note">
          Shared for review. The use-case description is never saved, so it is not shown here,
          and this page carries no account details of the person who shared it.
        </p>
      </div>
    </main>
  );
}
