import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ObligationsView } from "../components/AssessmentResultView";
import type { AssessmentResult, Obligation } from "../lib/assessment";
import { isAssessmentResult, toggleSubjectLocation } from "../lib/assessment";
import { OBLIGATIONS_HEADING, buildReportModel } from "../lib/report";
import { assessmentResult, completeInput as input, resultWithoutObligations } from "./assessment-fixture";
import recorded from "./fixtures/demo-responses.json";

const clinic = recorded["clinic-ai-vendor"];

afterEach(cleanup);

const [dpia] = assessmentResult.requiredObligations as Obligation[];

/** Mirrors the catalog's JURISDICTION_UNKNOWN entry, which carries no sources. */
const jurisdictionUnknown: Obligation = {
  id: "JURISDICTION_UNKNOWN",
  status: "recommended",
  title: "Confirm where the people in this data are located",
  summary: "Which assessments the law requires depends on where the people whose data you are using live.",
  whyItApplies: "The subject locations for this use case were not confirmed.",
  deadline: "Before relying on this assessment.",
  sources: [],
};

function withObligations(overrides: Partial<AssessmentResult>): AssessmentResult {
  return { ...assessmentResult, ...overrides };
}

describe("where the people in the data live", () => {
  it("lets several known jurisdictions be chosen together", () => {
    const picked = toggleSubjectLocation(toggleSubjectLocation([], "euEea"), "california");
    expect(picked).toEqual(["euEea", "california"]);
  });

  it("treats Not sure as standing alone, in both directions", () => {
    expect(toggleSubjectLocation(["euEea", "california"], "notSure")).toEqual(["notSure"]);
    expect(toggleSubjectLocation(["notSure"], "euEea")).toEqual(["euEea"]);
  });

  it("deselects a jurisdiction that is clicked twice", () => {
    expect(toggleSubjectLocation(["euEea", "california"], "euEea")).toEqual(["california"]);
  });
});

describe("the obligations contract", () => {
  it("accepts a result scored before obligations existed", () => {
    expect(resultWithoutObligations.requiredObligations).toBeUndefined();
    expect(isAssessmentResult(resultWithoutObligations)).toBe(true);
  });

  it("accepts a current result that carries them", () => {
    expect(isAssessmentResult(assessmentResult)).toBe(true);
  });

  it("rejects a catalog version with no obligation lists beside it", () => {
    expect(isAssessmentResult({ ...resultWithoutObligations, obligationsVersion: "1.0" })).toBe(false);
  });

  /**
   * The catalog's "confirm where these people live" entry cites no statute because it
   * makes no legal claim, and it is what every unanswered jurisdiction returns. Rejecting
   * it here would have failed every assessment answered "Not sure".
   */
  it("accepts an entry that cites no statute", () => {
    expect(isAssessmentResult(withObligations({
      requiredObligations: [],
      recommendedObligations: [jurisdictionUnknown],
    }))).toBe(true);
  });

  it("rejects a source that is not served over HTTPS", () => {
    expect(isAssessmentResult(withObligations({
      requiredObligations: [{ ...dpia, sources: [{ ...dpia.sources[0], url: "http://eur-lex.europa.eu/" }] }],
    }))).toBe(false);
  });

  it("rejects the same duty being both required and recommended", () => {
    expect(isAssessmentResult(withObligations({
      requiredObligations: [dpia],
      recommendedObligations: [dpia],
    }))).toBe(false);
  });
});

/**
 * demo-responses.json holds real backend responses, and
 * test_frontend_fixture_matches_the_backend asserts they still equal what the rules produce.
 * Validating it here means the two sides of the obligations contract are checked against
 * one recording rather than against each other's assumptions.
 */
describe("the recorded backend response", () => {
  it("is accepted by the client contract, obligations and all", () => {
    expect(isAssessmentResult(clinic.result)).toBe(true);
  });

  it("asks about the HIPAA exemption, with a cited primary source, rather than asserting a state duty", () => {
    expect(clinic.result.requiredObligations).toEqual([]);
    const [first] = clinic.result.recommendedObligations;
    expect(first.id).toBe("US_STATE_HIPAA_EXEMPTION");
    expect(first.sources.length).toBeGreaterThan(0);
    expect(first.sources.every((source) => source.url.startsWith("https://"))).toBe(true);
  });

  it("renders in the panel without crashing on real data", () => {
    render(<ObligationsView result={clinic.result as AssessmentResult} />);
    expect(screen.getByRole("heading", { name: /what the law requires/i })).toBeTruthy();
    expect(screen.getByRole("heading", { name: clinic.result.recommendedObligations[0].title })).toBeTruthy();
  });
});

describe("the obligations panel", () => {
  it("names the required duty, why it applies, and its source", () => {
    render(<ObligationsView input={input} result={assessmentResult} />);

    expect(screen.getByRole("heading", { name: /what the law requires/i })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Required/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: dpia.title })).toBeTruthy();
    expect(screen.getByText(dpia.whyItApplies)).toBeTruthy();
    const [source] = screen.getAllByRole("link");
    expect(source.getAttribute("href")).toBe(dpia.sources[0].url);
    expect(source.textContent).toContain(dpia.sources[0].title);
    expect(source.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText(dpia.sources[0].publisher, { exact: false })).toBeTruthy();
  });

  it("says which jurisdiction the answer was based on", () => {
    render(<ObligationsView input={input} result={assessmentResult} />);
    expect(screen.getByText(/Based on subjects in European Union or EEA/)).toBeTruthy();
  });

  it("says plainly that the jurisdiction is unconfirmed rather than naming Not sure", () => {
    render(<ObligationsView input={{ ...input, subjectLocations: ["notSure"] }} result={assessmentResult} />);
    expect(screen.getByText(/was not confirmed/i)).toBeTruthy();
    expect(screen.queryByText(/Based on subjects in Not sure/)).toBeNull();
  });

  it("omits the Recommended group when nothing is merely advised", () => {
    render(<ObligationsView input={input} result={assessmentResult} />);
    expect(screen.queryByRole("heading", { name: /^Recommended/ })).toBeNull();
  });

  /** Silence would read as "nothing applies", which is a far stronger claim than "we did not check". */
  it("renders nothing at all for a result scored before obligations existed", () => {
    const { container } = render(<ObligationsView input={input} result={resultWithoutObligations} />);
    expect(container.innerHTML).toBe("");
  });

  it("says plainly that nothing was triggered rather than showing an empty panel", () => {
    render(<ObligationsView input={input} result={withObligations({
      requiredObligations: [], recommendedObligations: [],
    })} />);
    expect(screen.getByText(/no documented assessment in catalog v1\.0 is triggered/i)).toBeTruthy();
    expect(screen.getByText(/not a legal opinion/i)).toBeTruthy();
  });

  it("renders a sourceless entry without an empty reference block", () => {
    render(<ObligationsView input={input} result={withObligations({
      requiredObligations: [], recommendedObligations: [jurisdictionUnknown],
    })} />);
    expect(screen.getByRole("heading", { name: jurisdictionUnknown.title })).toBeTruthy();
    expect(screen.queryByText(/regulatory reference/i)).toBeNull();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("always carries the catalog version and the disclaimer", () => {
    render(<ObligationsView input={input} result={assessmentResult} />);
    expect(screen.getByText(/Obligations catalog v1\.0/)).toBeTruthy();
    expect(screen.getByText(/not legal advice/i)).toBeTruthy();
  });
});

describe("the obligations pages of the report", () => {
  it("starts on a new page so it cannot be read as part of the score", () => {
    const section = buildReportModel(input, assessmentResult)
      .sections.find((item) => item.heading === OBLIGATIONS_HEADING);
    expect(section?.newPage).toBe(true);
  });

  it("carries each duty's deadline and source url", () => {
    const flat = JSON.stringify(buildReportModel(input, assessmentResult));
    expect(flat).toContain(dpia.deadline);
    expect(flat).toContain(dpia.sources[0].url);
  });

  it("records the jurisdiction with the other questionnaire answers", () => {
    const responses = buildReportModel(input, assessmentResult)
      .sections.find((item) => item.heading === "Questionnaire responses");
    const pairs = responses?.kind === "pairs" ? responses.pairs : [];
    expect(pairs).toContainEqual({
      label: "Where do the people in this data live?",
      value: "European Union or EEA",
    });
  });

  it("omits the obligations pages entirely for a result that has none", () => {
    const report = buildReportModel(input, resultWithoutObligations);
    expect(report.sections.map((item) => item.heading)).not.toContain(OBLIGATIONS_HEADING);
    expect(report.meta.map((item) => item.label)).not.toContain("Obligations catalog version");
  });
});
