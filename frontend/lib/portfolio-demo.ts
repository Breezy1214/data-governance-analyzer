import { riskLevelFor } from "./assessment";
import { DAY, type PortfolioSnapshot, type PortfolioVersion } from "./portfolio";

type DemoVersion = [score: number, status: PortfolioVersion["status"], daysAgo: number, factors: PortfolioVersion["factors"]];

/** Fictional organizations and relative dates; no accounts, database writes, or live assessments. */
export function demoPortfolio(asOf: string): PortfolioSnapshot {
  const sharing = { ruleId: "PARTICIPANTS_ONE", label: "One outside organization" };
  const health = { ruleId: "HEALTH", label: "Health information" };
  const retention = { ruleId: "RETENTION", label: "Identifiable artifacts retained" };
  const project = (
    n: number,
    owner: string,
    purpose: PortfolioVersion["purpose"],
    dataTypes: PortfolioVersion["dataTypes"],
    versions: DemoVersion[],
  ): PortfolioVersion[] =>
    versions.map(([score, status, daysAgo, factors], i) => ({
      id: `demo-${n}-${i + 1}`,
      assessmentId: `demo-${n}`,
      ownerId: owner,
      ownerEmail: owner,
      purpose,
      dataTypes,
      version: i + 1,
      score,
      status,
      savedAt: new Date(Date.parse(asOf) - daysAgo * DAY).toISOString(),
      level: riskLevelFor(score),
      rulesVersion: "2.0",
      factors,
    }));
  return {
    asOf,
    reviewIntervalDays: 365,
    versionLimit: 1000,
    limitExceeded: false,
    versions: [
      ...project(1, "morgan@clinic.example", "healthResearch", ["health", "emails"], [
        [86, "rejected", 520, [health, sharing, retention]],
        [48, "approved", 395, [health, sharing]],
      ]),
      ...project(2, "alex@retail.example", "advertising", ["emails", "adId"], [
        [42, "approved", 420, [sharing]],
        [72, "in_review", 20, [sharing, retention]],
      ]),
      ...project(3, "sam@university.example", "analytics", ["names"], [[18, "approved", 350, []]]),
      ...project(4, "alex@retail.example", "fraud", ["financial"], [[55, "changes_requested", 80, [sharing, retention]]]),
    ],
  };
}
