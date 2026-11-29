import { describe, expect, it } from "vitest";
import {
  buildCppaModel,
  buildDpiaModel,
  buildJsonExport,
} from "../lib/compliance-exports";
import { renderReportDocx } from "../lib/docx-report";
import { renderAssessmentPdf } from "../lib/report";
import type { ReportModel } from "../lib/report";
import { approvalEvent as APPROVAL, assessmentResult, completeInput as input } from "./assessment-fixture";

/**
 * jspdf writes its text uncompressed, so the words are readable in the raw bytes —
 * once the PDF string escaping is undone, since "(a)" is stored as "\(a\)".
 */
async function pdfText(model: ReportModel): Promise<string> {
  const doc = await renderAssessmentPdf(model);
  return Buffer.from(doc.output("arraybuffer") as ArrayBuffer)
    .toString("latin1")
    .replace(/\\([()\\])/g, "$1");
}

async function docxText(model: ReportModel): Promise<string> {
  const bytes = Buffer.from(await renderReportDocx(model));
  const { unzipSync, strFromU8 } = await import("fflate");
  const xml = strFromU8(unzipSync(new Uint8Array(bytes))["word/document.xml"]);
  return xml
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;|&apos;/g, "'")
    .replace(/\s+/g, " ");
}

it.each([["PDF", pdfText], ["Word", docxText]] as const)("the %s DPIA contains each Article 35(7) sub-paragraph", async (_name, extract) => {
  const text = await extract(buildDpiaModel(input, assessmentResult));
  for (const heading of ["(a) Systematic description", "(b) Necessity", "(c) Risks", "(d) Measures"]) {
    expect(text).toContain(heading);
  }
});

describe("the generated PDF", () => {
  it("contains the CPPA attestation block", async () => {
    const text = await pdfText(buildCppaModel(input, assessmentResult));
    expect(text).toContain("Attestation");
    expect(text).toContain("Negative impacts");
  });

  it("carries the pending control-mapping notice", async () => {
    const text = await pdfText(buildDpiaModel(input, assessmentResult));
    expect(text).toContain("PENDING REVIEW");
  });
});

describe("the generated Word document", () => {
  it("leaves the DPO advice and signature blank for a human", async () => {
    const text = await docxText(buildDpiaModel(input, assessmentResult));
    expect(text).toContain("Data protection officer's advice");
    expect(text).toContain("Controller's decision");
    const withApproval = await docxText(buildDpiaModel(input, assessmentResult, APPROVAL));
    const dpoAt = withApproval.indexOf("Data protection officer's advice");
    expect(withApproval.slice(dpoAt, dpoAt + 120)).not.toContain(APPROVAL.actor_name);
  });

  it("carries the control-mapping notice and a mapped control", async () => {
    const text = await docxText(buildCppaModel(input, assessmentResult));
    expect(text).toContain("PENDING REVIEW");
    expect(text).toContain("NIST Privacy Framework");
  });
});

describe("the recorded review", () => {
  it("is included when the assessment was approved", async () => {
    for (const model of [buildDpiaModel(input, assessmentResult, APPROVAL), buildCppaModel(input, assessmentResult, APPROVAL)]) {
      const text = await docxText(model);
      expect(text).toContain("Assessment review record");
      expect(text).toContain(APPROVAL.actor_name);
      expect(text).toContain(APPROVAL.comment);
    }
  });

  it("says so plainly when the assessment was not approved", async () => {
    const text = await docxText(buildDpiaModel(input, assessmentResult));
    expect(text).toContain("Assessment review record");
    expect(text).toContain("Not approved in the register");
  });

  it("appears in the JSON export for both states", () => {
    const approved = buildJsonExport(input, assessmentResult, APPROVAL);
    expect(approved.reviewRecord.approved).toBe(true);
    expect(approved.reviewRecord.approvedBy).toBe(APPROVAL.actor_name);
    expect(approved.reviewRecord.note).toMatch(/not a legal sign-off/i);

    const unapproved = buildJsonExport(input, assessmentResult);
    expect(unapproved.reviewRecord.approved).toBe(false);
    expect(unapproved.reviewRecord).not.toHaveProperty("approvedBy");
  });
});

describe("the control-mapping approval status", () => {
  it("is carried in the JSON export", () => {
    const json = buildJsonExport(input, assessmentResult);
    expect(json.assessment.controlMappingApprovalStatus).toBe("pending");
    expect(json.assessment.controlMappingCheckedOn).toBeTruthy();
  });

  it("is in the metadata of both documents", () => {
    for (const model of [buildDpiaModel(input, assessmentResult), buildCppaModel(input, assessmentResult)]) {
      expect(model.meta.find((m) => m.label === "Control mapping status")?.value).toBe("Pending review");
    }
  });
});
