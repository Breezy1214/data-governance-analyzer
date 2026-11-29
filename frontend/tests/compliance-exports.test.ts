import { describe, expect, it } from "vitest";
import {
  CPPA_NOT_FILED,
  DPIA_NOT_FILED,
  buildCppaModel,
  buildDpiaModel,
  buildJsonExport,
  controlsFor,
} from "../lib/compliance-exports";
import type { ReportModel } from "../lib/report";
import { assessmentResult, completeInput as input, resultWithoutObligations } from "./assessment-fixture";

const dpia = buildDpiaModel(input, assessmentResult);
const cppa = buildCppaModel(input, assessmentResult);

const headings = (model: ReportModel) => model.sections.map((s) => s.heading);
const flat = (model: ReportModel) => JSON.stringify(model);

describe("the DPIA export", () => {
  it("fills the description of processing from the assessment", () => {
    const body = flat(dpia);
    expect(body).toContain("Health information");
    expect(body).toContain("European Union or EEA");
    expect(body).toContain(assessmentResult.guidance);
  });

  it("carries every recommendation as a measure", () => {
    const measures = dpia.sections.find((s) => s.heading.startsWith("(d)"));
    expect(measures?.kind).toBe("list");
    expect(measures?.kind === "list" && measures.items).toHaveLength(assessmentResult.recommendations.length);
  });

  it("leaves the DPO advice and controller decision blank for a human", () => {
    const signOff = dpia.sections.find((s) => s.heading === "Consultation and sign-off");
    const pairs = signOff?.kind === "pairs" ? signOff.pairs : [];
    expect(pairs.map((p) => p.label)).toContain("Data protection officer's advice");
    expect(pairs.every((p) => p.value === "")).toBe(true);
  });

  it("says outright that it is not a filed DPIA", () => {
    expect(flat(dpia)).toContain(DPIA_NOT_FILED);
  });
});

describe("the CPPA export", () => {
  it("contains the sections the regulations ask a business to record", () => {
    const text = headings(cppa).join(" | ");
    for (const section of ["The processing", "Negative impacts", "Safeguards", "Benefits", "Attestation"]) {
      expect(text).toContain(section);
    }
  });

  it("carries the submission deadline from the obligations catalog when it applies", () => {
    const californian = buildCppaModel(input, {
      ...assessmentResult,
      requiredObligations: [{
        id: "CPPA_RISK_ASSESSMENT", status: "required", title: "California risk assessment",
        summary: "s", whyItApplies: "w", deadline: "Submit by 1 April 2028.",
        sources: [{ publisher: "CPPA", title: "Regulations", url: "https://cppa.ca.gov/" }],
      }],
    });
    expect(flat(californian)).toContain("Submit by 1 April 2028.");
  });

  it("says outright that it is not a submitted assessment", () => {
    expect(flat(cppa)).toContain(CPPA_NOT_FILED);
  });

  it("leaves the attestation unsigned", () => {
    const attestation = cppa.sections.find((s) => s.heading === "Attestation");
    const pairs = attestation?.kind === "pairs" ? attestation.pairs : [];
    expect(pairs.find((p) => p.label === "Signature")?.value).toBe("");
  });
});

describe("both exports", () => {
  it.each([["DPIA", buildDpiaModel], ["CPPA", buildCppaModel]] as const)("the %s redacts the description", (_name, build) => {
    const model = build({ ...input, description: "Contact sarah at sarah@example.com about it." }, assessmentResult);
    expect(flat(model)).not.toContain("sarah@example.com");
  });

  it("records the catalog versions needed to reproduce it", () => {
    for (const model of [dpia, cppa]) {
      const labels = model.meta.map((m) => m.label);
      expect(labels).toContain("Scoring rules version");
      expect(labels).toContain("Control mapping version");
    }
  });
});

describe("the JSON export", () => {
  const json = buildJsonExport(input, assessmentResult);

  it("never carries the free-text description", () => {
    const body = JSON.stringify(json);
    expect(body).not.toContain(input.description);
    expect(json).not.toHaveProperty("answers.description");
  });

  it("carries every answer, factor and recommendation", () => {
    expect(json.answers.purpose).toBe(input.purpose);
    expect(json.answers.subjectLocations).toEqual(input.subjectLocations);
    expect(json.factors).toHaveLength(assessmentResult.factors.length);
    expect(json.recommendations).toHaveLength(assessmentResult.recommendations.length);
  });

  it("carries the obligations with their sources", () => {
    expect(json.obligations[0].status).toBe("required");
    expect(json.obligations[0].sources[0]).toMatch(/^https:\/\//);
  });

  it("omits the obligations version for a result scored before they existed", () => {
    expect(buildJsonExport(input, resultWithoutObligations).assessment).not.toHaveProperty("obligationsVersion");
  });
});

describe("the control mapping", () => {
  it("names the framework beside the control id", () => {
    const lines = controlsFor("DOCUMENT_AI_TRAINING_DATA");
    expect(lines.some((line) => line.startsWith("NIST Privacy Framework"))).toBe(true);
    expect(lines.some((line) => line.startsWith("NIST AI Risk Management Framework"))).toBe(true);
    expect(lines.some((line) => line.startsWith("ISO/IEC 42001"))).toBe(true);
  });

  it("returns nothing for an unknown recommendation rather than guessing", () => {
    expect(controlsFor("NOT_A_REAL_RECOMMENDATION")).toEqual([]);
  });
});
