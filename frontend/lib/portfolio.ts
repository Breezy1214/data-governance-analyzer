import { DATA_TYPE_LABELS, PURPOSE_LABELS, type RiskLevel } from "./assessment";
import { STATUS_LABELS } from "./register";

export type PortfolioVersion = {
  id: string;
  assessmentId: string;
  ownerId: string;
  ownerEmail: string | null;
  version: number;
  status: keyof typeof STATUS_LABELS;
  score: number;
  level: RiskLevel;
  savedAt: string;
  purpose: string;
  dataTypes: string[];
  rulesVersion: string;
  mappingVersion: string;
  factors: { ruleId: string; label: string }[];
};
export type PortfolioSnapshot = {
  asOf: string;
  reviewIntervalDays: number;
  versionLimit: number;
  limitExceeded: boolean;
  versions: PortfolioVersion[];
};
export type PortfolioFilters = {
  owner: string;
  status: string;
  from: string;
  to: string;
  overdue: boolean;
};
export const EMPTY_FILTERS: PortfolioFilters = {
  owner: "",
  status: "",
  from: "",
  to: "",
  overdue: false,
};
export const RISK_LEVELS: RiskLevel[] = ["LOW", "MEDIUM", "HIGH"];
export const DAY = 86_400_000;

export function portfolioOwner(v: Pick<PortfolioVersion, "ownerEmail" | "ownerId">) {
  return v.ownerEmail || `Email unavailable (account ${v.ownerId})`;
}

export function portfolioTitle(v: PortfolioVersion) {
  const purposes: Record<string, string> = PURPOSE_LABELS;
  const types: Record<string, string> = DATA_TYPE_LABELS;
  return `${purposes[v.purpose] ?? "Assessment"} · ${v.dataTypes.map((t) => types[t] ?? t).join(", ") || "No personal data types"}`;
}

/** UTC calendar dates make reminder and date-filter boundaries identical on server and client. */
export function reviewDue(savedAt: string, interval: number, asOf: string) {
  const dueDate = new Date(Date.parse(savedAt.slice(0, 10)) + interval * DAY)
    .toISOString()
    .slice(0, 10);
  const days = Math.round(
    (Date.parse(dueDate) - Date.parse(asOf.slice(0, 10))) / DAY,
  );
  const label =
    days < 0
      ? `Overdue by ${-days} ${days === -1 ? "day" : "days"}`
      : days === 0
        ? "Due today"
        : days <= 30
          ? `Due in ${days} ${days === 1 ? "day" : "days"}`
          : "On schedule";
  return { dueDate, days, label };
}

/** Count each project once, using its latest shared version, never each historical version as a new project. */
export function portfolioSummary(
  snapshot: PortfolioSnapshot,
  filters: PortfolioFilters,
) {
  const grouped = new Map<string, PortfolioVersion[]>();
  for (const v of snapshot.versions) {
    const history = grouped.get(v.assessmentId);
    if (history) history.push(v);
    else grouped.set(v.assessmentId, [v]);
  }
  const projects = [...grouped.values()].map((versions) => {
    const history = versions.toSorted((a, b) => a.version - b.version);
    const latest = history.at(-1)!;
    return {
      latest,
      history,
      due: reviewDue(
        latest.savedAt,
        snapshot.reviewIntervalDays,
        snapshot.asOf,
      ),
    };
  });
  const invalidRange = Boolean(
    filters.from && filters.to && filters.from > filters.to,
  );
  const filtered = projects
    .filter(
      ({ latest: v, due }) =>
        !invalidRange &&
        (!filters.owner || v.ownerId === filters.owner) &&
        (!filters.status || v.status === filters.status) &&
        (!filters.from || v.savedAt.slice(0, 10) >= filters.from) &&
        (!filters.to || v.savedAt.slice(0, 10) <= filters.to) &&
        (!filters.overdue || due.days < 0),
    )
    .sort((a, b) => b.latest.savedAt.localeCompare(a.latest.savedAt));
  const risks = Object.fromEntries(
    RISK_LEVELS.map((r) => [
      r,
      filtered.filter((p) => p.latest.level === r).length,
    ]),
  );
  const statuses = Object.fromEntries(
    Object.keys(STATUS_LABELS).map((s) => [
      s,
      filtered.filter((p) => p.latest.status === s).length,
    ]),
  );
  const factors = new Map<
    string,
    { key: string; label: string; rulesVersion: string; count: number }
  >();
  for (const { latest } of filtered) {
    const seen = new Set<string>();
    for (const f of latest.factors) {
      const key = `${latest.rulesVersion}:${f.ruleId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const item = factors.get(key) ?? {
        key,
        label: f.label,
        rulesVersion: latest.rulesVersion,
        count: 0,
      };
      item.count += 1;
      factors.set(key, item);
    }
  }
  return {
    projects: filtered,
    total: projects.length,
    invalidRange,
    risks,
    statuses,
    overdue: filtered.filter((p) => p.due.days < 0).length,
    factors: [...factors.values()]
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 5),
  };
}
