import { describe, expect, it } from "vitest";
import {
  CONTROL_MAPPING_NOTICE,
  buildCppaModel,
  buildDpiaModel,
  buildJsonExport,
} from "../lib/compliance-exports";
import { renderReportDocx } from "../lib/docx-report";
import { renderAssessmentPdf } from "../lib/report";
import type { ReportModel } from "../lib/report";
import { assessmentResult, completeInput as input } from "./assessment-fixture";

/**
 * Checks what is inside the generated files, not just that bytes were produced.
 * A size check passes on a document with every section missing.
 */

const APPROVAL = {
  id: 1,
  assessment_id: "2f6f8a0e-0000-4000-8000-00000000abcd",
  version: 3,
  actor_id: "11111111-2222-4333-8444-555555555555",
  actor_name: "reviewer@example.test",
  occurred_at: "2026-11-20T09:30:00.000Z",
  from_status: "in_review",
  to_status: "approved",
  comment: "Approved with the retention change agreed.",
  rules_version: "2.0",
  mapping_version: "2.0",
} as const;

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

/** The visible words of a .docx, with the XML tags stripped. */
async function docxText(model: ReportModel): Promise<string> {
  const bytes = Buffer.from(await renderReportDocx(model));
  const { unzipSync, strFromU8 } = await import("fflate");
  const xml = strFromU8(unzipSync(new Uint8Array(bytes))["word/document.xml"]);
  return xml
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;|&apos;/g, "'")
    .replace(/\s+/g, " ");
}

describe("the generated PDF", () => {
  it("contains each Article 35(7) sub-paragraph", async () => {
    const text = await pdfText(buildDpiaModel(input, assessmentResult));
    for (const heading of ["(a) Systematic description", "(b) Necessity", "(c) Risks", "(d) Measures"]) {
      expect(text).toContain(heading);
    }
  });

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
  it("contains each Article 35(7) sub-paragraph", async () => {
    const text = await docxText(buildDpiaModel(input, assessmentResult));
    for (const heading of ["(a) Systematic description", "(b) Necessity", "(c) Risks", "(d) Measures"]) {
      expect(text).toContain(heading);
    }
  });

  it("leaves the DPO advice and signature blank for a human", async () => {
    const text = await docxText(buildDpiaModel(input, assessmentResult));
    expect(text).toContain("Data protection officer's advice");
    expect(text).toContain("Controller's decision");
    // No approval is injected into those rows, even when one is recorded.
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
      expect(text).toContain("Approved with the retention change agreed.");
    }
  });

  it("says so plainly when the assessment was not approved", async () => {
    const text = await docxText(buildDpiaModel(input, assessmentResult));
    expect(text).toContain("Assessment review record");
    expect(text).toContain("Not approved in the register");
  });

  /** An internal approval is not the DPO consultation Article 35(2) asks for. */
  it("never presents the internal approval as legal sign-off", async () => {
    const text = await docxText(buildDpiaModel(input, assessmentResult, APPROVAL));
    expect(text).toContain("not a data protection officer's advice");
  });

  it("appears in the JSON export for both states", () => {
    const approved = buildJsonExport(input, assessmentResult, new Date(), APPROVAL);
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

  it("warns in words, not just a version number", () => {
    expect(CONTROL_MAPPING_NOTICE).toMatch(/PENDING REVIEW/);
    expect(CONTROL_MAPPING_NOTICE).toMatch(/Confirm each mapping/);
  });
});
