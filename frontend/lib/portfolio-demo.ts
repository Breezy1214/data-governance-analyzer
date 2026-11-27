import {
  DAY,
  type PortfolioSnapshot,
  type PortfolioVersion,
} from "./portfolio";
import { riskLevelFor } from "./assessment";

/** Fictional organizations and relative dates; no accounts, database writes, or live assessments. */
export function demoPortfolio(asOf: string): PortfolioSnapshot {
  const date = (daysAgo: number) =>
    new Date(Date.parse(asOf) - daysAgo * DAY).toISOString();
  const factors = {
    sharing: { ruleId: "PARTICIPANTS_ONE", label: "One outside organization" },
    health: { ruleId: "HEALTH", label: "Health information" },
    retention: {
      ruleId: "RETENTION",
      label: "Identifiable artifacts retained",
    },
  };
  const make = (
    project: number,
    owner: string,
    purpose: string,
    dataTypes: string[],
    version: number,
    score: number,
    status: PortfolioVersion["status"],
    daysAgo: number,
    risks: PortfolioVersion["factors"],
  ): PortfolioVersion => ({
    id: `demo-${project}-${version}`,
    assessmentId: `demo-${project}`,
    ownerId: owner,
    ownerEmail: owner,
    purpose,
    dataTypes,
    version,
    score,
    status,
    savedAt: date(daysAgo),
    level: riskLevelFor(score),
    rulesVersion: "2.0",
    mappingVersion: "2.0",
    factors: risks,
  });
  return {
    asOf,
    reviewIntervalDays: 365,
    versionLimit: 1000,
    limitExceeded: false,
    versions: [
      make(
        1,
        "morgan@clinic.example",
        "healthResearch",
        ["health", "emails"],
        1,
        86,
        "rejected",
        520,
        [factors.health, factors.sharing, factors.retention],
      ),
      make(
        1,
        "morgan@clinic.example",
        "healthResearch",
        ["health", "emails"],
        2,
        48,
        "approved",
        395,
        [factors.health, factors.sharing],
      ),
      make(
        2,
        "alex@retail.example",
        "advertising",
        ["emails", "adId"],
        1,
        42,
        "approved",
        420,
        [factors.sharing],
      ),
      make(
        2,
        "alex@retail.example",
        "advertising",
        ["emails", "adId"],
        2,
        72,
        "in_review",
        20,
        [factors.sharing, factors.retention],
      ),
      make(
        3,
        "sam@university.example",
        "analytics",
        ["names"],
        1,
        18,
        "approved",
        350,
        [],
      ),
      make(
        4,
        "alex@retail.example",
        "fraud",
        ["financial"],
        1,
        55,
        "changes_requested",
        80,
        [factors.sharing, factors.retention],
      ),
    ],
  };
}
