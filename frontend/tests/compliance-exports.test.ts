import { describe, expect, it } from "vitest";
import {
  CPPA_NOT_FILED,
  DPIA_NOT_FILED,
  buildCppaModel,
  buildDpiaModel,
  buildJsonExport,
  controlsFor,
} from "../lib/compliance-exports";
import { renderReportDocx } from "../lib/docx-report";
import { renderAssessmentPdf } from "../lib/report";
import type { ReportModel } from "../lib/report";
import { assessmentResult, completeInput as input, resultWithoutObligations } from "./assessment-fixture";
import controlCatalog from "../lib/control-mapping.json";
import mappings from "./recommendation-ids";

const dpia = buildDpiaModel(input, assessmentResult);
const cppa = buildCppaModel(input, assessmentResult);

const headings = (model: ReportModel) => model.sections.map((s) => s.heading);
const flat = (model: ReportModel) => JSON.stringify(model);

describe("the DPIA export", () => {
  /** Article 35(7) lists four things a DPIA "shall contain". All four must be present. */
  it("contains each sub-paragraph of Article 35(7)", () => {
    const text = headings(dpia).join(" | ");
    expect(text).toContain("(a) Systematic description of the processing");
    expect(text).toContain("(b) Necessity and proportionality");
    expect(text).toContain("(c) Risks to the rights and freedoms");
    expect(text).toContain("(d) Measures envisaged to address the risks");
  });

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

  it("never carries a lawful basis it did not determine", () => {
    expect(flat(dpia)).toContain("This tool does not determine a lawful basis");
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

  it("falls back to telling the reader to check the schedule", () => {
    expect(flat(cppa)).toContain("Confirm the current CPPA submission schedule.");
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
  it.each([["dpia", dpia], ["cppa", cppa]] as const)("%s redacts the description", (_name, model) => {
    const withSecret = _name === "dpia"
      ? buildDpiaModel({ ...input, description: "Contact sarah at sarah@example.com about it." }, assessmentResult)
      : buildCppaModel({ ...input, description: "Contact sarah at sarah@example.com about it." }, assessmentResult);
    expect(flat(withSecret)).not.toContain("sarah@example.com");
    expect(flat(model)).toBeTruthy();
  });

  it.each([["dpia", dpia], ["cppa", cppa]] as const)("%s renders to PDF", async (_name, model) => {
    const doc = await renderAssessmentPdf(model);
    expect((doc.output("arraybuffer") as ArrayBuffer).byteLength).toBeGreaterThan(1000);
  });

  it.each([["dpia", dpia], ["cppa", cppa]] as const)("%s renders to a real docx", async (_name, model) => {
    const bytes = Buffer.from(await renderReportDocx(model));
    // "PK" is the zip signature every Open XML document starts with.
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    expect(bytes.length).toBeGreaterThan(2000);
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
  const json = buildJsonExport(input, assessmentResult, new Date("2026-11-22T10:00:00Z"));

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

  it("is stable for the same assessment", () => {
    const again = buildJsonExport(input, assessmentResult, new Date("2026-11-22T10:00:00Z"));
    expect(JSON.stringify(again)).toBe(JSON.stringify(json));
  });
});

describe("the control mapping", () => {
  it("maps every recommendation the catalog can produce", () => {
    for (const id of mappings) expect(Object.keys(controlCatalog.controls)).toContain(id);
  });

  it("maps no recommendation that does not exist", () => {
    for (const id of Object.keys(controlCatalog.controls)) expect(mappings).toContain(id);
  });

  it("names the framework beside the control id", () => {
    const lines = controlsFor("DOCUMENT_AI_TRAINING_DATA");
    expect(lines.some((line) => line.startsWith("NIST Privacy Framework"))).toBe(true);
    expect(lines.some((line) => line.startsWith("NIST AI Risk Management Framework"))).toBe(true);
    expect(lines.some((line) => line.startsWith("ISO/IEC 42001"))).toBe(true);
  });

  /** AI RMF is about AI systems; mapping unrelated advice to it would be noise. */
  it("only cites the AI RMF where the recommendation concerns AI", () => {
    const withAi = Object.entries(controlCatalog.controls)
      .filter(([, v]) => "nistAiRmf" in v)
      .map(([k]) => k);
    expect(withAi).toEqual(["DOCUMENT_AI_TRAINING_DATA", "RECORD_THE_DECISION"]);
  });

  it("returns nothing for an unknown recommendation rather than guessing", () => {
    expect(controlsFor("NOT_A_REAL_RECOMMENDATION")).toEqual([]);
  });
});
