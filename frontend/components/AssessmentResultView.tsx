import type { AssessmentInput, AssessmentResult, Obligation, Recommendation, RiskLevel } from "@/lib/assessment";
import { DATA_TYPE_LABELS, PURPOSE_LABELS, RISK_THRESHOLDS, hasObligations, subjectLocationText } from "@/lib/assessment";
import {
  BASED_ON_LABEL, EVERY_ASSESSMENT_LABEL, NOT_A_LEGAL_OPINION, OBLIGATIONS_HEADING, REFERENCE_HEADING, formatCheckedOn,
} from "@/lib/report";
import { LocalTime } from "./LocalTime";

/** Shared by the wizard and a saved assessment, so a result reads the same in both. */

const { lowMax, mediumMax } = RISK_THRESHOLDS;
export const RISK_LABELS: Record<RiskLevel, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };
export const riskLevelText = (level: RiskLevel) => `${RISK_LABELS[level]} risk`;
export const riskScoreText = (level: RiskLevel, score: number) => `${RISK_LABELS[level]} · ${score}`;
export const RISK_BANDS: { level: RiskLevel; label: string; range: string }[] = [
  { level: "LOW", label: RISK_LABELS.LOW, range: `0–${lowMax}` },
  { level: "MEDIUM", label: RISK_LABELS.MEDIUM, range: `${lowMax + 1}–${mediumMax}` },
  { level: "HIGH", label: RISK_LABELS.HIGH, range: `${mediumMax + 1}–100` },
];

const RING_RADIUS = 70;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

export function ScoreRing({ score }: { score: number }) {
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
      <div><span className="score-number">{score}</span><span className="score-total">out of 100</span></div>
    </div>
  );
}

/** A cited source: the lead text (a statement or a publisher), then a link to the source itself. */
type SourceLink = { lead: string; title: string; url: string };

function ReferenceList({ items }: { items: SourceLink[] }) {
  return items.length > 0 && (
    <div className="recommendation-references">
      <h5>{REFERENCE_HEADING}</h5>
      <ul>
        {items.map((entry) => (
          <li key={`${entry.lead}|${entry.url}`}>
            {entry.lead}{" "}
            <a href={entry.url} target="_blank" rel="noopener noreferrer">
              Source: {entry.title}<span className="sr-only"> (opens in a new tab)</span>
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
  return <>
    <div className="result-grid">
      <div className="card score-card">
        <h3 className="card-title">Overall risk score</h3>
        <ScoreRing score={result.score} />
        <ul className="band-list">
          {RISK_BANDS.map((band) => (
            <li key={band.level} data-risk={band.level.toLowerCase()} aria-current={band.level === result.level ? "true" : undefined}>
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
      </div>
    </div>
    <Limitations items={result.limitations} />
  </>;
}

function Limitations({ items }: { items: string[] }) {
  return items.length > 0 && (
    <div className="limitations" role="note">
      <h3>Specialist review</h3>
      {items.map((item) => <p key={item}>{item}</p>)}
    </div>
  );
}

/** The verdict at the top of the recommendations: the score, what it means, and what needs a specialist. */
export function ResultVerdict({ result }: { result: AssessmentResult }) {
  return (
    <div className="card verdict">
      <ScoreRing score={result.score} />
      <div>
        <p className="verdict-level risk-label">{riskLevelText(result.level)}</p>
        <p className="verdict-guidance">{result.guidance}</p>
      </div>
      <Limitations items={result.limitations} />
    </div>
  );
}

/**
 * The results page: a main column with the what-if panel beside it, and anything `extra` above the panel.
 * The DOM order (extra, panel, main) is the one-column reading order.
 */
export function ResultsLayout({ extra, panel, main }: { extra?: React.ReactNode; panel?: React.ReactNode; main: React.ReactNode }) {
  return (
    <div className="results">
      <div className="results-layout" data-extra={extra ? "" : undefined}>
        {extra && <div className="results-extra">{extra}</div>}
        {panel}
        <div className="results-main">{main}</div>
      </div>
    </div>
  );
}

/** What the what-if simulator adds to a recommendation that changes a scored answer. */
export type SafeguardParts = { toggle: React.ReactNode; points: React.ReactNode; change: string; applied: boolean };

/** A row that shows only its title until opened, so a long list stays scannable. */
function DetailRow({ title, level = 4, meta, lead, children, applied }: {
  title: string;
  level?: 4 | 5;
  meta?: React.ReactNode;
  lead?: React.ReactNode;
  children: React.ReactNode;
  applied?: boolean;
}) {
  const Heading = level === 5 ? "h5" : "h4";
  return (
    <li className="detail-row" data-applied={applied || undefined}>
      {lead}
      <details>
        <summary><Heading>{title}</Heading>{meta && <span className="detail-row-meta">{meta}</span>}</summary>
        <div className="detail-row-body">{children}</div>
      </details>
    </li>
  );
}

function RecommendationRow({ item, parts }: { item: Recommendation; parts: SafeguardParts | null }) {
  return (
    <DetailRow title={item.title} meta={parts?.points} lead={parts?.toggle} applied={parts?.applied}>
      <p>{item.action}</p>
      <dl className="detail-list">
        {parts && <div><dt>Changes your answer</dt><dd>{parts.change}</dd></div>}
        <div><dt>Why it applies</dt><dd>{item.rationale}</dd></div>
        <div><dt>{BASED_ON_LABEL}</dt><dd>{item.basedOn.length > 0 ? item.basedOn.join(", ") : EVERY_ASSESSMENT_LABEL}</dd></div>
      </dl>
      <ReferenceList items={item.references.map((reference) => ({
        lead: reference.statement, title: reference.sourceTitle, url: reference.sourceUrl,
      }))} />
    </DetailRow>
  );
}

/**
 * Recommendations split by what they do: those that lower the score (with the simulator's switches)
 * and the rest. Without a simulator they form one list.
 */
export function RecommendationsView({ recommendations, safeguard }: {
  recommendations: Recommendation[];
  safeguard?: (item: Recommendation) => SafeguardParts | null;
}) {
  const rows = recommendations.map((item) => ({ item, parts: safeguard?.(item) ?? null }));
  const lowering = rows.filter((row) => row.parts);
  const others = rows.filter((row) => !row.parts);
  const list = (group: typeof rows) => (
    <ul className="detail-rows">{group.map(({ item, parts }) => <RecommendationRow key={item.id} item={item} parts={parts} />)}</ul>
  );
  return (
    <section className="card actions-card" aria-label="Recommended actions">
      {lowering.length > 0 && <><h3 className="card-title">Lowers the score</h3>{list(lowering)}</>}
      {others.length > 0 && <><h3 className="card-title">{lowering.length > 0 ? "Also needed" : "Recommended actions"}</h3>{list(others)}</>}
    </section>
  );
}

/** One strength of claim, Required or Recommended, kept as separate lists so the two never blur together. */
function ObligationList({ heading, items }: { heading: string; items: Obligation[] }) {
  return items.length > 0 && (
    <div className="obligation-group">
      <h4>{heading}</h4>
      <ul className="detail-rows">
        {items.map((item) => (
          <DetailRow key={item.id} title={item.title} level={5}>
            <p>{item.summary}</p>
            <dl className="detail-list">
              <div><dt>Why it applies</dt><dd>{item.whyItApplies}</dd></div>
              <div><dt>Deadline</dt><dd>{item.deadline}</dd></div>
            </dl>
            <ReferenceList items={item.sources.map(({ publisher, title, url }) => ({ lead: publisher, title, url }))} />
          </DetailRow>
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
  if (!hasObligations(result)) return null;
  const { requiredObligations: required, recommendedObligations: recommended } = result;
  const locations = input?.subjectLocations ?? [];
  const unconfirmed = locations.length === 1 && locations[0] === "notSure";
  return (
    <div className="card obligations">
      <h3 className="card-title">{OBLIGATIONS_HEADING}</h3>
      {locations.length > 0 && (
        <p className="lede">
          {unconfirmed
            ? "Where these people live was not confirmed, so no jurisdiction's duties are listed."
            : `Based on subjects in ${subjectLocationText(locations)}.`}
        </p>
      )}
      {required.length === 0 && recommended.length === 0 ? (
        <p>
          No documented assessment in catalog v{result.obligationsVersion} is triggered by these
          answers. {NOT_A_LEGAL_OPINION}
        </p>
      ) : <>
        <ObligationList heading="Required" items={required} />
        <ObligationList heading="Recommended" items={recommended} />
      </>}
      <p className="method-note">
        {result.obligationsDisclaimer} Obligations catalog v{result.obligationsVersion}; citations
        checked {formatCheckedOn(result.obligationsCheckedOn)}.
      </p>
    </div>
  );
}

export function AssessmentRecord({ input, result, description = input.description, status }: {
  input: AssessmentInput;
  result: AssessmentResult;
  description?: string;
  status?: string;
}) {
  return (
    <details className="summary card">
      <summary>Assessment record</summary>
      <dl>
        <div><dt>Use case</dt><dd>{description}</dd></div>
        <div><dt>Data</dt><dd>{input.dataTypes.map((item) => DATA_TYPE_LABELS[item]).join(", ")}</dd></div>
        <div><dt>Purpose</dt><dd>{PURPOSE_LABELS[input.purpose]}</dd></div>
        {input.subjectLocations.length > 0 && (
          <div>
            <dt>Subjects located in</dt>
            <dd>{subjectLocationText(input.subjectLocations)}</dd>
          </div>
        )}
        {status && <div><dt>Status</dt><dd>{status}</dd></div>}
        <div><dt>Scoring rules version</dt><dd>{result.rulesVersion}</dd></div>
        <div>
          <dt>Recommendation catalog</dt>
          <dd>
            v{result.mappingVersion}, {result.mappingApprovalStatus === "approved" ? "approved" : "approval pending"};
            sources checked {formatCheckedOn(result.sourcesCheckedOn)}
          </dd>
        </div>
        <div><dt>API version</dt><dd>{result.apiVersion}</dd></div>
        <div><dt>Assessed</dt><dd><LocalTime value={result.assessedAt} /></dd></div>
      </dl>
    </details>
  );
}
