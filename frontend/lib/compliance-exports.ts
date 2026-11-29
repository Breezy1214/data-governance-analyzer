import {
  CHOICE_FIELDS,
  PURPOSE_LABELS,
  subjectLocationText,
  type AssessmentInput,
  type AssessmentResult,
  type Obligation,
} from "./assessment";
import {
  DISCLAIMER,
  NOT_A_LEGAL_OPINION,
  answerLabel,
  dataTypeText,
  factorItems,
  formatAssessedAt,
  formatCheckedOn,
  obligationText,
  renderAssessmentPdf,
  signOffPairs,
  type ReportModel,
  type ReportSection,
} from "./report";
import type { ReviewEvent } from "./review";
import { redactSensitiveData } from "./sensitive-data";
import controlCatalog from "./control-mapping.json";

/**
 * DPIA (GDPR Article 35(7)) and CPPA exports, built as the same ReportModel the PDF
 * renderer takes. Each is a drafted record for a human to complete and sign, not a filing.
 */

export const DPIA_NOT_FILED =
  "This is a drafted record, not a filed DPIA. Article 35(7) requires the controller to seek "
  + "the advice of its data protection officer where one is designated, and to record that advice "
  + "and the controller's decision. Those steps happen outside this tool.";

export const CPPA_NOT_FILED =
  "This is a drafted summary, not a submitted risk assessment. The CPPA regulations require a "
  + "business to retain the assessment and submit the required information, including a signed "
  + "attestation, to the Agency on the published schedule. Those steps happen outside this tool.";

type FrameworkKey = "nistPf" | "nistAiRmf" | "iso42001";
type ControlCatalog = {
  version: string;
  approvalStatus: "pending" | "approved";
  checkedOn: string;
  frameworks: Record<FrameworkKey, { name: string; url: string }>;
  controls: Record<string, Partial<Record<FrameworkKey, string[]>>>;
};

const CONTROLS = controlCatalog as ControlCatalog;

export const CONTROL_MAPPING_APPROVAL = CONTROLS.approvalStatus;

/** Travels inside every file: a reader with only the document has no other way to learn the mappings are unapproved. */
export const CONTROL_MAPPING_NOTICE = CONTROLS.approvalStatus === "approved"
  ? `Control mappings from catalog v${CONTROLS.version}, approved; checked ${formatCheckedOn(CONTROLS.checkedOn)}.`
  : `Control mappings from catalog v${CONTROLS.version} are PENDING REVIEW and have not been approved. `
    + `Checked ${formatCheckedOn(CONTROLS.checkedOn)}. Confirm each mapping before relying on it.`;

export function controlsFor(recommendationId: string): string[] {
  const mapped = CONTROLS.controls[recommendationId];
  if (!mapped) return [];
  return (Object.entries(mapped) as [FrameworkKey, string[]][])
    .map(([key, ids]) => `${CONTROLS.frameworks[key].name}: ${ids.join(", ")}`);
}

function locations(input: AssessmentInput): string {
  return subjectLocationText(input.subjectLocations) || "Not answered";
}

function measures(result: AssessmentResult): string[] {
  return result.recommendations.map((item) => {
    const controls = controlsFor(item.id);
    const mapping = controls.length > 0 ? ` Mapped controls — ${controls.join("; ")}.` : "";
    return `${item.title}: ${item.action} Why: ${item.rationale}${mapping}`;
  });
}

/**
 * Kept apart from the DPO advice and attestation, which stay blank: an internal approval
 * is not the consultation Article 35(2) asks for and must not read as one.
 */
function reviewRecordSection(signOff: ReviewEvent | undefined): ReportSection {
  if (!signOff) {
    return {
      heading: "Assessment review record",
      kind: "pairs",
      pairs: [{
        label: "Status",
        value: "Not approved in the register at the time of export. This document records no internal sign-off.",
      }],
    };
  }
  return {
    heading: "Assessment review record",
    kind: "pairs",
    pairs: [
      {
        label: "What this is",
        value: "An internal approval recorded in this tool. It is not a data protection officer's "
          + "advice, a supervisory authority consultation, or a legal attestation.",
      },
      ...signOffPairs(signOff, "Approved by"),
    ],
  };
}

function sharedMeta(result: AssessmentResult): { label: string; value: string }[] {
  return [
    { label: "Assessed", value: formatAssessedAt(result.assessedAt) },
    { label: "Scoring rules version", value: result.rulesVersion },
    { label: "Recommendation catalog version", value: result.mappingVersion },
    { label: "Control mapping version", value: CONTROLS.version },
    { label: "Control mapping status", value: CONTROL_MAPPING_APPROVAL === "approved" ? "Approved" : "Pending review" },
    ...(result.obligationsVersion
      ? [{ label: "Obligations catalog version", value: result.obligationsVersion }]
      : []),
  ];
}

/** Headings name the Article 35(7) sub-paragraphs so a reviewer can check the record against the Article. */
export function buildDpiaModel(input: AssessmentInput, result: AssessmentResult, signOff?: ReviewEvent): ReportModel {
  const obligations = [...(result.requiredObligations ?? []), ...(result.recommendedObligations ?? [])];

  const sections: ReportSection[] = [
    {
      heading: "Status of this record",
      kind: "paragraph",
      body: DPIA_NOT_FILED,
    },
    {
      heading: "(a) Systematic description of the processing",
      kind: "pairs",
      pairs: [
        { label: "Description of the envisaged processing", value: redactSensitiveData(input.description).trim() },
        { label: "Purpose of the processing", value: PURPOSE_LABELS[input.purpose] },
        { label: "Categories of personal data", value: dataTypeText(input) },
        { label: "Location of data subjects", value: locations(input) },
        { label: "Recipients", value: answerLabel("participants", input) },
        { label: "Who controls the processing environment", value: answerLabel("environmentControl", input) },
        { label: "Protection applied to identifiers", value: answerLabel("identifierProtection", input) },
        { label: "Retention of keys, hashes or copies", value: answerLabel("retainedArtifacts", input) },
      ],
    },
    {
      heading: "(b) Necessity and proportionality",
      kind: "pairs",
      pairs: [
        { label: "Lawful basis", value: "To be recorded by the controller. This tool does not determine a lawful basis." },
        { label: "Data minimisation", value: `${input.dataTypes.length} categor${input.dataTypes.length === 1 ? "y" : "ies"} of personal data: ${dataTypeText(input)}` },
        { label: "Could the data be reused beyond this purpose?", value: answerLabel("secondaryUse", input) },
        { label: "Will it be combined with other datasets?", value: answerLabel("combined", input) },
        { label: "Does identifiable data change custody?", value: answerLabel("custodyChange", input) },
        { label: "Proportionality", value: result.guidance },
      ],
    },
    {
      heading: "(c) Risks to the rights and freedoms of data subjects",
      kind: "pairs",
      pairs: [
        { label: "Assessed risk", value: `${result.score} out of 100 (${result.level})` },
        { label: "Rules version", value: result.rulesVersion },
      ],
    },
    {
      heading: "(c) Risk factors identified",
      kind: "list",
      items: factorItems(result),
    },
    {
      heading: "(d) Measures envisaged to address the risks",
      kind: "list",
      ordered: true,
      items: measures(result),
    },
    { heading: "Control mapping status", kind: "paragraph", body: CONTROL_MAPPING_NOTICE },
  ];

  if (result.limitations.length > 0) {
    sections.push({ heading: "Matters requiring specialist review", kind: "list", items: result.limitations });
  }

  if (obligations.length > 0) {
    sections.push({ heading: "Related legal obligations", kind: "list", items: obligations.map(obligationText) });
  }

  sections.push(
    reviewRecordSection(signOff),
    {
      heading: "Consultation and sign-off",
      kind: "pairs",
      newPage: true,
      pairs: [
        { label: "Data protection officer's advice", value: "" },
        { label: "Controller's decision", value: "" },
        { label: "Name and role", value: "" },
        { label: "Date", value: "" },
        { label: "Prior consultation with the supervisory authority required?", value: "" },
      ],
    },
    { heading: "Disclaimer", kind: "paragraph", body: DISCLAIMER },
  );

  return {
    title: "Data Protection Impact Assessment (GDPR Article 35)",
    meta: sharedMeta(result),
    risk: { level: result.level, score: result.score },
    sections,
  };
}

export function buildCppaModel(input: AssessmentInput, result: AssessmentResult, signOff?: ReviewEvent): ReportModel {
  const cppa = (result.requiredObligations ?? []).find((item) => item.id === "CPPA_RISK_ASSESSMENT");

  const sections: ReportSection[] = [
    { heading: "Status of this record", kind: "paragraph", body: CPPA_NOT_FILED },
    {
      heading: "The processing",
      kind: "pairs",
      pairs: [
        { label: "Purpose of processing", value: PURPOSE_LABELS[input.purpose] },
        { label: "Categories of personal information", value: dataTypeText(input) },
        { label: "Location of consumers", value: locations(input) },
        { label: "Parties involved", value: answerLabel("participants", input) },
        { label: "Operational elements", value: `${answerLabel("environmentControl", input)}; identifiers ${answerLabel("identifierProtection", input).toLowerCase()}` },
        { label: "Description", value: redactSensitiveData(input.description).trim() },
      ],
    },
    {
      heading: "Negative impacts to consumer privacy",
      kind: "list",
      items: factorItems(result),
    },
    {
      heading: "Safeguards to address those impacts",
      kind: "list",
      ordered: true,
      items: measures(result),
    },
    { heading: "Control mapping status", kind: "paragraph", body: CONTROL_MAPPING_NOTICE },
    {
      heading: "Benefits and the business's determination",
      kind: "pairs",
      pairs: [
        { label: "Assessed risk", value: `${result.score} out of 100 (${result.level})` },
        { label: "Guidance", value: result.guidance },
        { label: "Benefits to the business, consumer and public", value: "" },
        { label: "Whether benefits outweigh the risks, and why", value: "" },
        { label: "Decision", value: "" },
      ],
    },
    reviewRecordSection(signOff),
    {
      heading: "Attestation",
      kind: "pairs",
      newPage: true,
      pairs: [
        { label: "Submission deadline", value: cppa ? cppa.deadline : "Confirm the current CPPA submission schedule." },
        { label: "Name and role of the person who conducted the assessment", value: "" },
        { label: "Name and role of the person attesting", value: "" },
        { label: "Signature", value: "" },
        { label: "Date", value: "" },
      ],
    },
    { heading: "Disclaimer", kind: "paragraph", body: `${DISCLAIMER} ${NOT_A_LEGAL_OPINION}` },
  ];

  return {
    title: "California risk assessment summary (CPPA)",
    meta: sharedMeta(result),
    risk: { level: result.level, score: result.score },
    sections,
  };
}

export type JsonExport = {
  exportVersion: string;
  generatedAt: string;
  assessment: {
    schemaVersion: string;
    rulesVersion: string;
    mappingVersion: string;
    obligationsVersion?: string;
    controlMappingVersion: string;
    controlMappingApprovalStatus: "pending" | "approved";
    controlMappingCheckedOn: string;
    assessedAt: string;
    score: number;
    level: string;
    guidance: string;
  };
  answers: Record<string, string | string[]>;
  factors: { ruleId: string; label: string; points: number; category: string }[];
  recommendations: {
    id: string;
    priority: number;
    title: string;
    action: string;
    controls: Partial<Record<FrameworkKey, string[]>>;
  }[];
  obligations: { status: "required" | "recommended"; id: string; title: string; deadline: string; sources: string[] }[];
  reviewRecord: {
    approved: boolean;
    approvedBy?: string;
    approvedAt?: string;
    comment?: string;
    note: string;
  };
  limitations: string[];
  disclaimer: string;
};

/** No description: a file uploaded to a GRC tool is exactly where it must not reappear. */
export function buildJsonExport(
  input: AssessmentInput,
  result: AssessmentResult,
  signOff?: ReviewEvent,
  now = new Date(),
): JsonExport {
  const answers: Record<string, string | string[]> = {
    dataTypes: input.dataTypes,
    purpose: input.purpose,
    regulations: input.regulations,
    subjectLocations: input.subjectLocations,
  };
  for (const field of CHOICE_FIELDS) answers[field] = input[field];

  const obligations: JsonExport["obligations"] = [
    ...(result.requiredObligations ?? []).map((item) => ({ status: "required" as const, ...summarise(item) })),
    ...(result.recommendedObligations ?? []).map((item) => ({ status: "recommended" as const, ...summarise(item) })),
  ];

  return {
    exportVersion: "1.0",
    generatedAt: now.toISOString(),
    assessment: {
      schemaVersion: result.schemaVersion,
      rulesVersion: result.rulesVersion,
      mappingVersion: result.mappingVersion,
      ...(result.obligationsVersion ? { obligationsVersion: result.obligationsVersion } : {}),
      controlMappingVersion: CONTROLS.version,
      controlMappingApprovalStatus: CONTROLS.approvalStatus,
      controlMappingCheckedOn: CONTROLS.checkedOn,
      assessedAt: result.assessedAt,
      score: result.score,
      level: result.level,
      guidance: result.guidance,
    },
    answers,
    factors: result.factors.map(({ ruleId, label, points, category }) => ({ ruleId, label, points, category })),
    recommendations: result.recommendations.map((item) => ({
      id: item.id,
      priority: item.priority,
      title: item.title,
      action: item.action,
      controls: CONTROLS.controls[item.id] ?? {},
    })),
    obligations,
    reviewRecord: {
      approved: Boolean(signOff),
      ...(signOff?.actor_name ? { approvedBy: signOff.actor_name } : {}),
      ...(signOff?.occurred_at ? { approvedAt: signOff.occurred_at } : {}),
      ...(signOff?.comment ? { comment: redactSensitiveData(signOff.comment).trim() } : {}),
      note: "An internal approval recorded in this tool, not a legal sign-off, DPO advice or attestation.",
    },
    limitations: result.limitations,
    disclaimer: DISCLAIMER,
  };
}

function summarise(item: Obligation) {
  return {
    id: item.id,
    title: item.title,
    deadline: item.deadline,
    sources: item.sources.map((source) => source.url),
  };
}

export function exportProvenance(result: AssessmentResult): string {
  const checked = result.obligationsCheckedOn ? `, citations checked ${formatCheckedOn(result.obligationsCheckedOn)}` : "";
  return `Rules v${result.rulesVersion}, recommendations v${result.mappingVersion}, `
    + `controls v${CONTROLS.version}${result.obligationsVersion ? `, obligations v${result.obligationsVersion}` : ""}${checked}.`;
}

export type ExportFormat = "pdf" | "docx" | "json";
export type ExportKind = "dpia" | "cppa";

export const EXPORTS: Record<ExportKind, {
  label: string;
  filename: string;
  build: (input: AssessmentInput, result: AssessmentResult, signOff?: ReviewEvent) => ReportModel;
}> = {
  dpia: { label: "DPIA (GDPR Article 35)", filename: "dpia-gdpr-article-35", build: buildDpiaModel },
  cppa: { label: "California risk assessment (CPPA)", filename: "cppa-risk-assessment", build: buildCppaModel },
};

function save(bytes: BlobPart, type: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Revoking immediately can cancel the download in some browsers; a tick is enough.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Built in the browser from the assessment in memory, so nothing is uploaded. */
export async function downloadComplianceExport(
  kind: ExportKind,
  format: ExportFormat,
  assessment: { input: AssessmentInput; result: AssessmentResult; signOff?: ReviewEvent },
  signal: AbortSignal,
): Promise<void> {
  const { input, result, signOff } = assessment;
  const { filename: name, build } = EXPORTS[kind];

  if (format === "json") {
    save(JSON.stringify(buildJsonExport(input, result, signOff), null, 2), "application/json", `${name}.json`);
    return;
  }

  const model = build(input, result, signOff);

  if (format === "docx") {
    const { renderReportDocx, DOCX_MEDIA_TYPE } = await import("./docx-report");
    if (signal.aborted) return;
    const bytes = await renderReportDocx(model);
    if (!signal.aborted) save(bytes, DOCX_MEDIA_TYPE, `${name}.docx`);
    return;
  }

  const doc = await renderAssessmentPdf(model);
  if (!signal.aborted) doc.save(`${name}.pdf`);
}
