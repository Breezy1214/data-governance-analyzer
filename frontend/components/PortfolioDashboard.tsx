"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { riskLevelText, riskScoreText } from "@/components/AssessmentResultView";
import { STATUS_LABELS, assessmentPath, assessmentTitle } from "@/lib/register";
import {
  EMPTY_FILTERS,
  RISK_LEVELS,
  portfolioSummary,
  portfolioOwner,
  type PortfolioFilters,
  type PortfolioSnapshot,
  type PortfolioVersion,
} from "@/lib/portfolio";

function Risk({ entry }: { entry: Pick<PortfolioVersion, "level" | "score"> }) {
  return (
    <span data-risk={entry.level.toLowerCase()} className="risk-label">
      {riskScoreText(entry.level, entry.score)}
    </span>
  );
}

export function PortfolioDashboard({
  snapshot,
  demo = false,
}: {
  snapshot: PortfolioSnapshot;
  demo?: boolean;
}) {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const summary = useMemo(
    () => portfolioSummary(snapshot, filters),
    [snapshot, filters],
  );
  const owners = useMemo(
    () =>
      [
        ...new Map(
          snapshot.versions.map((v) => [v.ownerId, portfolioOwner(v)]),
        ).entries(),
      ].sort((a, b) => a[1].localeCompare(b[1])),
    [snapshot],
  );
  const update =
    (key: keyof PortfolioFilters) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setFilters((f) => ({
        ...f,
        [key]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value,
      }));
  const trends = summary.projects.filter((p) => p.history.length > 1);
  if (snapshot.limitExceeded) {
    return (
      <section className="card" aria-labelledby="portfolio-limit">
        <h2 className="card-title" id="portfolio-limit">Portfolio is too large to display</h2>
        <p role="alert">
          This workspace has more than {snapshot.versionLimit} shared versions.
        </p>
        <Link href="/reviews">Review shared assessments</Link>
      </section>
    );
  }
  return (
    <div className="portfolio">
      <section className="card" aria-labelledby="portfolio-filters">
        <h2 className="card-title" id="portfolio-filters">Find assessments</h2>
        <div className="portfolio-filters">
          <label>
            Owner email
            <select
              value={filters.owner}
              onChange={update("owner")}
            >
              <option value="">All owners</option>
              {owners.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select
              value={filters.status}
              onChange={update("status")}
            >
              <option value="">All statuses</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Saved from (UTC)
            <input
              type="date"
              value={filters.from}
              aria-invalid={summary.invalidRange}
              onChange={update("from")}
            />
          </label>
          <label>
            Saved through (UTC)
            <input
              type="date"
              value={filters.to}
              aria-invalid={summary.invalidRange}
              onChange={update("to")}
            />
          </label>
        </div>
        {summary.invalidRange && (
          <p role="alert" className="error">
            The start date must be on or before the end date.
          </p>
        )}
        <div className="actions wrap">
          <label className="choice">
            <input
              className="choice-input"
              type="checkbox"
              checked={filters.overdue}
              onChange={update("overdue")}
            />
            <span className="choice-mark" aria-hidden="true" />
            Overdue only
          </label>
          <span className="method-note" role="status" aria-live="polite">
            Showing {summary.projects.length} of {summary.total} assessments ·{" "}
            {summary.overdue} overdue
          </span>
          <button
            className="secondary"
            onClick={() => setFilters(EMPTY_FILTERS)}
          >
            Clear filters
          </button>
        </div>
      </section>
      <section className="portfolio-counts" aria-label="Risk counts">
        {RISK_LEVELS.map((level) => (
          <div className="card" data-risk={level.toLowerCase()} key={level}>
            <h2 className="risk-label">{riskLevelText(level)}</h2>
            <strong className="portfolio-count">{summary.risks[level]}</strong>
            <span> {summary.risks[level] === 1 ? "assessment" : "assessments"}</span>
          </div>
        ))}
      </section>
      <section className="card" aria-labelledby="portfolio-status">
        <h2 className="card-title" id="portfolio-status">Review status</h2>
        <dl className="portfolio-statuses">
          {Object.entries(STATUS_LABELS).map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{summary.statuses[key]}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="card" aria-labelledby="portfolio-risks">
        <h2 className="card-title" id="portfolio-risks">Most common risk factors</h2>
        {summary.factors.length ? (
          <ol className="factor-list">
            {summary.factors.map((f) => (
              <li key={f.key}>
                <div>
                  <span>
                    {f.label} <small>(rules {f.rulesVersion})</small>
                  </span>
                  <b>
                    {f.count} of {summary.projects.length}
                  </b>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="method-note">No contributing risk factors in this selection.</p>
        )}
      </section>
      <section className="card" aria-labelledby="portfolio-assessments">
        <h2 className="card-title" id="portfolio-assessments">Assessments and review dates</h2>
        <p className="method-note">
          Reviews are due {snapshot.reviewIntervalDays} days after the latest shared version.
        </p>
        {summary.projects.length ? (
          <div
            className="portfolio-table-scroll"
            role="region"
            aria-label="Assessment overview"
            tabIndex={0}
          >
            <table className="register-table">
              <caption className="sr-only">
                Latest shared assessments matching all filters
              </caption>
              <thead>
                <tr>
                  <th scope="col">Assessment</th>
                  <th scope="col">Owner email</th>
                  <th scope="col">Risk</th>
                  <th scope="col">Status</th>
                  <th scope="col">Saved (UTC)</th>
                  <th scope="col">Review due (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {summary.projects.map(({ latest: v, due }) => (
                  <tr key={v.assessmentId}>
                    <th scope="row">
                      {demo ? (
                        assessmentTitle(v)
                      ) : (
                        <Link href={assessmentPath(v.assessmentId, v.version)}>
                          {assessmentTitle(v)}
                        </Link>
                      )}
                      <small>Version {v.version}</small>
                    </th>
                    <td>{portfolioOwner(v)}</td>
                    <td>
                      <Risk entry={v} />
                    </td>
                    <td>{STATUS_LABELS[v.status]}</td>
                    <td className="register-saved">{v.savedAt.slice(0, 10)}</td>
                    <td>
                      <span className={due.days < 0 ? "portfolio-overdue" : ""}>
                        {due.label}
                      </span>
                      <small>{due.dueDate}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="method-note">
            {summary.total
              ? "No assessments match these filters."
              : "No assessments have been shared with this workspace yet."}
          </p>
        )}
      </section>
      <section className="card" aria-labelledby="portfolio-trends">
        <h2 className="card-title" id="portfolio-trends">Risk trends across reassessments</h2>
        {trends.map(({ latest, history }) => {
            const delta = latest.score - history[0].score;
            const changedRules =
              new Set(history.map((v) => v.rulesVersion)).size > 1;
            return (
              <details className="portfolio-trend" key={latest.assessmentId}>
                <summary>
                  {assessmentTitle(latest)} —{" "}
                  {delta === 0
                    ? "No score change"
                    : `${Math.abs(delta)} points ${delta < 0 ? "lower" : "higher"}`}{" "}
                  across {history.length} shared versions
                </summary>
                {changedRules && (
                  <p className="sample-note">
                    Scoring rules changed between these versions.
                  </p>
                )}
                <table className="register-table">
                  <caption className="sr-only">
                    Score history for {assessmentTitle(latest)}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Version</th>
                      <th scope="col">Saved (UTC)</th>
                      <th scope="col">Risk score</th>
                      <th scope="col">Scoring rules</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((v) => (
                      <tr key={v.id}>
                        <th scope="row">{v.version}</th>
                        <td>{v.savedAt.slice(0, 10)}</td>
                        <td>
                          <Risk entry={v} />
                        </td>
                        <td>{v.rulesVersion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            );
          })}
        {!trends.length && (
          <p className="method-note">No reassessment history in this selection yet.</p>
        )}
      </section>
    </div>
  );
}
