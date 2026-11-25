import type { Metadata } from "next";
import { ObligationsView, ScoreBreakdown } from "@/components/AssessmentResultView";
import { LocalTime } from "@/components/LocalTime";
import { readPublicFromBackend } from "@/lib/backend-proxy";
import { toSharedAssessment } from "@/lib/share";

/** A shared link must never be indexed: the URL is the credential. */
export const metadata: Metadata = {
  title: "Shared assessment · Data Governance Readiness Analyzer",
  robots: { index: false, follow: false, nocache: true },
};

export default async function SharedAssessmentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const shared = toSharedAssessment(await readPublicFromBackend(`/shared/${encodeURIComponent(token)}`));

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
      <div className="step-panel" data-risk={result.level.toLowerCase()}>
        <p className="sample-note">
          Read-only shared assessment · version {version} · saved <LocalTime value={savedAt} />.
          This link stops working on <LocalTime value={expiresAt} />. Nothing here can be changed.
        </p>
        <h1>
          The proposed use case is <em><span className="risk-icon" aria-hidden="true" />{result.level.toLowerCase()} risk.</em>
        </h1>

        <ScoreBreakdown result={result} />
        <ObligationsView input={input} result={result} />

        <div className="card">
          <h2 className="card-title">Recommended actions</h2>
          <ol className="recommendation-list">
            {result.recommendations.map((item) => (
              <li key={item.id}>
                <span className="recommendation-index">{String(item.priority).padStart(2, "0")}</span>
                <div>
                  <h3>{item.title}</h3>
                  <p className="recommendation-action">{item.action}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="method-note">
          Shared for review. The use-case description is never saved, so it is not shown here,
          and this page carries no account details of the person who shared it.
        </p>
      </div>
    </main>
  );
}
