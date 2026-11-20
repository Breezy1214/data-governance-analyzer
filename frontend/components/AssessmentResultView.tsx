import type { AssessmentInput, AssessmentResult, Obligation, Recommendation, Reference, RiskLevel } from "@/lib/assessment";
import { DATA_TYPE_LABELS, PURPOSE_LABELS, RISK_THRESHOLDS, SUBJECT_LOCATION_LABELS } from "@/lib/assessment";
import { BASED_ON_LABEL, EVERY_ASSESSMENT_LABEL, REFERENCE_HEADING, formatCheckedOn } from "@/lib/report";
import { LocalTime } from "./LocalTime";

/** Shared by the wizard and a saved assessment, so a result reads the same in both. */

const { lowMax, mediumMax } = RISK_THRESHOLDS;
export const RISK_LABELS: Record<RiskLevel, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };
export const RISK_BANDS: { level: RiskLevel; label: string; range: string }[] = [
  { level: "LOW", label: RISK_LABELS.LOW, range: `0–${lowMax}` },
  { level: "MEDIUM", label: RISK_LABELS.MEDIUM, range: `${lowMax + 1}–${mediumMax}` },
  { level: "HIGH", label: RISK_LABELS.HIGH, range: `${mediumMax + 1}–100` },
];

const RING_RADIUS = 70;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** `display` replaces the printed number, so the simulator can count up to a new score. */
export function ScoreRing({ score, display = score }: { score: number; display?: React.ReactNode }) {
  const filled = (score / 100) * RING_LENGTH;
  return (
    <div className="score-ring">
      <svg viewBox="0 0 180 180" aria-hidden="true">
        <circle className="ring-track" cx="90" cy="90" r={RING_RADIUS} />
        <circle
          className="ring-value"
          cx="90"
          cy="90"
          r={RING_RADIUS}
          strokeDasharray={`${filled} ${RING_LENGTH}`}
          transform="rotate(-90 90 90)"
        />
      </svg>
      <div><span className="score-number">{display}</span><span className="score-total">out of 100</span></div>
    </div>
  );
}

function ReferenceList({ items }: { items: Reference[] }) {
  return items.length > 0 && (
    <div className="recommendation-references">
      <h5>{REFERENCE_HEADING}</h5>
      <ul>
        {items.map((entry) => (
          <li key={entry.statement}>
            {entry.statement}{" "}
            <a href={entry.sourceUrl} target="_blank" rel="noopener noreferrer">
              Source: {entry.sourceTitle}<span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ScoreBreakdown({ result }: { result: AssessmentResult }) {
  // Bars share one scale, the heaviest rule in this result's rules version, so their lengths compare.
  // Results saved before the API sent that scale fall back to their own heaviest factor.
  const factorScale = result.maxFactorPoints ?? Math.max(1, ...result.factors.map((factor) => factor.points));
  return (
    <div className="result-grid">
      <div className="card score-card">
        <h3 className="card-title">Overall risk score</h3>
        <ScoreRing score={result.score} />
        <ul className="band-list">
          {RISK_BANDS.map((band) => (
            <li key={band.level} data-risk={band.level.toLowerCase()} aria-current={band.level === result.level ? "true" : undefined}>
              <span className="risk-icon" aria-hidden="true" />
              <span>{band.label}</span>
              <b>{band.range}</b>
            </li>
          ))}
        </ul>
        <p className="score-guidance">{result.guidance}</p>
      </div>
      <div className="card factor-card">
        <h3 className="card-title">What drives this score</h3>
        <ul className="factor-list">
          {result.factors.map((factor) => (
            <li key={factor.label}>
              <div><span>{factor.label}</span><b>+{factor.points}</b></div>
              <span className="factor-bar" aria-hidden="true"><i style={{ width: `${(factor.points / factorScale) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
        <p className="method-note">Transparent rules, capped at 100. Review the versioned rubric for assumptions and thresholds.</p>
      </div>
    </div>
  );
}

export function RecommendationsView({ result, order = result.recommendations, toolbar, safeguard }: {
  result: AssessmentResult;
  /** The same recommendations, possibly re-sorted; numbering keeps each one's priority. */
  order?: Recommendation[];
  toolbar?: React.ReactNode;
  /** The what-if control for a recommendation, if it has one. */
  safeguard?: (item: Recommendation) => React.ReactNode;
}) {
  return <>
    <div className="card">
      <div className="outcome-head">
        <b className="risk-label risk-pill"><span className="risk-icon" aria-hidden="true" />{result.level} RISK · {result.score}/100</b>
        <span className="outcome-counts">
          {result.recommendations.length} recommendations
        </span>
      </div>
      <p className="outcome-guidance">{result.guidance}</p>
      {result.limitations.length > 0 && <div className="limitations"><h3>Specialist review required</h3>{result.limitations.map((item) => <p key={item}>{item}</p>)}</div>}
    </div>

    <div className="card safeguards">
      <h3 className="card-title">Recommended actions</h3>
      {toolbar}
      <ol className="recommendation-list">
        {order.map((item) => (
          <li key={item.id}>
            <span className="recommendation-index">{String(item.priority).padStart(2, "0")}</span>
            <div>
              <h4>{item.title}</h4>
              <p className="recommendation-action">{item.action}</p>
              {safeguard?.(item)}
              <ReferenceList items={item.references} />
              <details className="recommendation-why">
                <summary>Why this applies</summary>
                <div>
                  <p>{item.rationale}</p>
                  {item.basedOn.length > 0 ? (
                    <div className="recommendation-trace">
                      <b>{BASED_ON_LABEL}</b>
                      <ul>{item.basedOn.map((label) => <li key={label}>{label}</li>)}</ul>
                    </div>
                  ) : <p>{EVERY_ASSESSMENT_LABEL}</p>}
                </div>
              </details>
            </div>
          </li>
        ))}
      </ol>
      <p className="method-note">Recommendation catalog v{result.mappingVersion}: {result.mappingApprovalStatus === "approved" ? "approved" : "approval pending"}. Sources checked {formatCheckedOn(result.sourcesCheckedOn)}.</p>
    </div>
  </>;
}

/**
 * One strength of claim: all Required duties, or all Recommended ones. They are rendered
 * by separate calls rather than one merged list so the two can never blur together.
 * Renders nothing when empty, so an absent group leaves no stray heading behind.
 */
function ObligationList({ heading, blurb, items }: { heading: string; blurb: string; items: Obligation[] }) {
  return items.length > 0 && (
    <div className="obligation-group">
      <h4>{heading} <span className="outcome-counts">{items.length}</span></h4>
      <p className="method-note">{blurb}</p>
      <ul className="obligation-list">
        {items.map((item) => (
          <li key={item.id}>
            <h5>{item.title}</h5>
            <p>{item.summary}</p>
            <dl className="obligation-meta">
              <div><dt>Why it applies</dt><dd>{item.whyItApplies}</dd></div>
              <div><dt>Deadline</dt><dd>{item.deadline}</dd></div>
            </dl>
            {item.sources.length > 0 && <div className="recommendation-references">
              <h5>{REFERENCE_HEADING}</h5>
              <ul>
                {item.sources.map((source) => (
                  <li key={source.url}>
                    {source.publisher}{" "}
                    <a href={source.url} target="_blank" rel="noopener noreferrer">
                      Source: {source.title}<span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * What the law requires for this use case, by where the subjects live (SCRUM-33).
 *
 * Renders nothing for a result scored before schema 3.1, which carried no
 * obligations: an empty panel would read as "nothing applies", which is a
 * different and far more dangerous claim than "we did not check".
 */
export function ObligationsView({ input, result }: { input?: AssessmentInput; result: AssessmentResult }) {
  const required = result.requiredObligations ?? [];
  const recommended = result.recommendedObligations ?? [];
  if (result.obligationsVersion === undefined) return null;

  const locations = input?.subjectLocations ?? [];
  const unconfirmed = locations.length === 1 && locations[0] === "notSure";
  return (
    <div className="card obligations">
      <h3 className="card-title">What the law requires</h3>
      {locations.length > 0 && (
        <p className="lede">
          {unconfirmed
            ? "Where these people live was not confirmed, so no jurisdiction's duties are listed."
            : `Based on subjects in ${locations.map((item) => SUBJECT_LOCATION_LABELS[item]).join(", ")}.`}
        </p>
      )}
      {required.length === 0 && recommended.length === 0 ? (
        <p>
          No documented assessment in catalog v{result.obligationsVersion} is triggered by these answers.
          That is not a legal opinion: an obligation can still apply for reasons this questionnaire
          does not ask about.
        </p>
      ) : <>
        <ObligationList
          heading="Required"
          blurb="A documented assessment the jurisdiction obliges you to carry out."
          items={required}
        />
        <ObligationList
          heading="Recommended"
          blurb="Not obligatory on these answers, but the regulator or standard advises it."
          items={recommended}
        />
      </>}
      <p className="method-note">
        {result.obligationsDisclaimer} Obligations catalog v{result.obligationsVersion}
        {result.obligationsCheckedOn && <>; citations checked {formatCheckedOn(result.obligationsCheckedOn)}</>}.
      </p>
    </div>
  );
}

export function AssessmentRecord({ input, result, description = input.description, status, open }: {
  input: AssessmentInput;
  result: AssessmentResult;
  description?: string;
  status?: string;
  open?: boolean;
}) {
  return (
    <details className="summary card" open={open}>
      <summary>Assessment record</summary>
      <dl>
        <div><dt>Use case</dt><dd>{description}</dd></div>
        <div><dt>Data</dt><dd>{input.dataTypes.map((item) => DATA_TYPE_LABELS[item]).join(", ")}</dd></div>
        <div><dt>Purpose</dt><dd>{PURPOSE_LABELS[input.purpose]}</dd></div>
        {input.subjectLocations.length > 0 && (
          <div>
            <dt>Subjects located in</dt>
            <dd>{input.subjectLocations.map((item) => SUBJECT_LOCATION_LABELS[item]).join(", ")}</dd>
          </div>
        )}
        {status && <div><dt>Status</dt><dd>{status}</dd></div>}
        <div><dt>Scoring rules version</dt><dd>{result.rulesVersion}</dd></div>
        <div><dt>Recommendation catalog version</dt><dd>{result.mappingVersion}</dd></div>
        <div><dt>API version</dt><dd>{result.apiVersion}</dd></div>
        <div><dt>Assessed</dt><dd><LocalTime value={result.assessedAt} /></dd></div>
      </dl>
    </details>
  );
}
