import {
  CHOICE_QUESTIONS,
  CHOICE_FIELDS,
  DATA_TYPE_LABELS,
  PURPOSE_LABELS,
  SUBJECT_LOCATION_LABELS,
  type AssessmentInput,
  type AssessmentResult,
  type ChoiceField,
  type Obligation,
} from "./assessment";
import {
  DISCLAIMER,
  NOT_A_LEGAL_OPINION,
  formatAssessedAt,
  formatCheckedOn,
  type ReportModel,
  type ReportSection,
} from "./report";
import type { ReviewEvent } from "./review";
import { redactSensitiveData } from "./sensitive-data";
import controlCatalog from "./control-mapping.json";

/**
 * Compliance-format exports (SCRUM-36).
 *
 * The standard report says what we found. These say it in the shape a compliance team
 * has to file: a GDPR Article 35(7) DPIA and a CPPA risk-assessment summary. Both are
 * built from the same assessment, in the browser, from the same ReportModel the PDF
 * renderer already takes — so a new format costs a builder, not a new renderer.
 *
 * None of this is a filed assessment. It is a drafted record for a human to complete,
 * check and sign, and every export says so.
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

export const CONTROL_MAPPING_VERSION = CONTROLS.version;
export const CONTROL_MAPPING_APPROVAL = CONTROLS.approvalStatus;
export const CONTROL_MAPPING_CHECKED_ON = CONTROLS.checkedOn;

/**
 * Said beside the mappings in every export. An exported file outlives the screen it was
 * made on: whoever opens it has no other way to learn the mappings are still unapproved.
 */
export const CONTROL_MAPPING_NOTICE = CONTROLS.approvalStatus === "approved"
  ? `Control mappings from catalog v${CONTROLS.version}, approved; checked ${formatCheckedOn(CONTROLS.checkedOn)}.`
  : `Control mappings from catalog v${CONTROLS.version} are PENDING REVIEW and have not been approved. `
    + `Checked ${formatCheckedOn(CONTROLS.checkedOn)}. Confirm each mapping before relying on it.`;

/** The controls a recommendation helps satisfy, as "Framework: ID, ID" lines. */
export function controlsFor(recommendationId: string): string[] {
  const mapped = CONTROLS.controls[recommendationId];
  if (!mapped) return [];
  return (Object.entries(mapped) as [FrameworkKey, string[]][])
    .map(([key, ids]) => `${CONTROLS.frameworks[key].name}: ${ids.join(", ")}`);
}

function answer(field: ChoiceField, input: AssessmentInput): string {
  const options: Record<string, string> = CHOICE_QUESTIONS[field].options;
  return options[input[field]] ?? "Not answered";
}

function listOr(values: string[], fallback: string): string {
  return values.length > 0 ? values.join(", ") : fallback;
}

function dataTypes(input: AssessmentInput): string {
  return listOr(input.dataTypes.map((item) => DATA_TYPE_LABELS[item]), "None selected");
}

function locations(input: AssessmentInput): string {
  return listOr(input.subjectLocations.map((item) => SUBJECT_LOCATION_LABELS[item]), "Not answered");
}

function obligationLine(item: Obligation): string {
  const sources = item.sources.map((s) => `${s.publisher}, ${s.title}, ${s.url}`).join("; ");
  return `${item.title}. ${item.summary} Why it applies: ${item.whyItApplies} Deadline: ${item.deadline}`
    + (sources ? ` Sources: ${sources}` : "");
}

/** Every recommendation, with the controls it maps to, as one list item each. */
function measures(result: AssessmentResult): string[] {
  return result.recommendations.map((item) => {
    const controls = controlsFor(item.id);
    const mapping = controls.length > 0 ? ` Mapped controls — ${controls.join("; ")}.` : "";
    return `${item.title}: ${item.action} Why: ${item.rationale}${mapping}`;
  });
}

/**
 * The approval already recorded in the register. It is a record of who signed off inside
 * this tool, kept apart from the DPO advice and the legal attestation, which stay blank:
 * an internal approval is not the consultation Article 35(2) asks for, and presenting it
 * as one would be the most dangerous thing these documents could do.
 */
function reviewRecordSection(signOff: ReviewEvent | undefined): ReportSection[] {
  if (!signOff) {
    return [{
      heading: "Assessment review record",
      kind: "pairs",
      pairs: [{
        label: "Status",
        value: "Not approved in the register at the time of export. This document records no internal sign-off.",
      }],
    }];
  }
  const recorded = signOff.actor_id
    ? [
      { label: "Approved by", value: signOff.actor_name },
      { label: "Reviewer account ID", value: signOff.actor_id },
      { label: "Approved at", value: formatAssessedAt(signOff.occurred_at) },
      { label: "Assessment version", value: `${signOff.assessment_id} / ${signOff.version}` },
      { label: "Decision comment", value: redactSensitiveData(signOff.comment).trim() },
      { label: "Rubric and catalog", value: `${signOff.rules_version} / ${signOff.mapping_version}` },
    ]
    : [{ label: "Approved by", value: "Not on record. This version was approved before sign-off records were kept." }];
  return [{
    heading: "Assessment review record",
    kind: "pairs",
    pairs: [
      {
        label: "What this is",
        value: "An internal approval recorded in this tool. It is not a data protection officer's "
          + "advice, a supervisory authority consultation, or a legal attestation.",
      },
      ...recorded,
    ],
  }];
}

function sharedMeta(result: AssessmentResult): { label: string; value: string }[] {
  return [
    { label: "Assessed", value: formatAssessedAt(result.assessedAt) },
    { label: "Scoring rules version", value: result.rulesVersion },
    { label: "Recommendation catalog version", value: result.mappingVersion },
    { label: "Control mapping version", value: CONTROL_MAPPING_VERSION },
    { label: "Control mapping status", value: CONTROL_MAPPING_APPROVAL === "approved" ? "Approved" : "Pending review" },
    ...(result.obligationsVersion
      ? [{ label: "Obligations catalog version", value: result.obligationsVersion }]
      : []),
  ];
}

/**
 * A DPIA laid out in the order Article 35(7) lists: (a) a systematic description of the
 * processing and its purposes, (b) necessity and proportionality, (c) the risks to the
 * rights and freedoms of data subjects, and (d) the measures envisaged to address them.
 *
 * The headings name the sub-paragraphs so a reviewer can check the record against the
 * Article without translating our wording into theirs.
 */
export function buildDpiaModel(input: AssessmentInput, result: AssessmentResult, signOff?: ReviewEvent): ReportModel {
  const required = result.requiredObligations ?? [];
  const recommended = result.recommendedObligations ?? [];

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
        { label: "Categories of personal data", value: dataTypes(input) },
        { label: "Location of data subjects", value: locations(input) },
        { label: "Recipients", value: answer("participants", input) },
        { label: "Who controls the processing environment", value: answer("environmentControl", input) },
        { label: "Protection applied to identifiers", value: answer("identifierProtection", input) },
        { label: "Retention of keys, hashes or copies", value: answer("retainedArtifacts", input) },
      ],
    },
    {
      heading: "(b) Necessity and proportionality",
      kind: "pairs",
      pairs: [
        { label: "Lawful basis", value: "To be recorded by the controller. This tool does not determine a lawful basis." },
        { label: "Data minimisation", value: `${input.dataTypes.length} categor${input.dataTypes.length === 1 ? "y" : "ies"} of personal data: ${dataTypes(input)}` },
        { label: "Could the data be reused beyond this purpose?", value: answer("secondaryUse", input) },
        { label: "Will it be combined with other datasets?", value: answer("combined", input) },
        { label: "Does identifiable data change custody?", value: answer("custodyChange", input) },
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
      items: result.factors.length > 0
        ? result.factors.map((factor) => `${factor.label} (+${factor.points})`)
        : ["No risk factors applied to this use case."],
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

  if (required.length > 0 || recommended.length > 0) {
    sections.push({
      heading: "Related legal obligations",
      kind: "list",
      items: [...required, ...recommended].map(obligationLine),
    });
  }

  sections.push(
    ...reviewRecordSection(signOff),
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

/** The CPPA risk-assessment summary: purpose, processing, risks, safeguards, decision. */
export function buildCppaModel(input: AssessmentInput, result: AssessmentResult, signOff?: ReviewEvent): ReportModel {
  const cppa = (result.requiredObligations ?? []).find((item) => item.id === "CPPA_RISK_ASSESSMENT");

  const sections: ReportSection[] = [
    { heading: "Status of this record", kind: "paragraph", body: CPPA_NOT_FILED },
    {
      heading: "The processing",
      kind: "pairs",
      pairs: [
        { label: "Purpose of processing", value: PURPOSE_LABELS[input.purpose] },
        { label: "Categories of personal information", value: dataTypes(input) },
        { label: "Location of consumers", value: locations(input) },
        { label: "Parties involved", value: answer("participants", input) },
        { label: "Operational elements", value: `${answer("environmentControl", input)}; identifiers ${answer("identifierProtection", input).toLowerCase()}` },
        { label: "Description", value: redactSensitiveData(input.description).trim() },
      ],
    },
    {
      heading: "Negative impacts to consumer privacy",
      kind: "list",
      items: result.factors.length > 0
        ? result.factors.map((factor) => `${factor.label} (+${factor.points})`)
        : ["No risk factors applied to this use case."],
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
    ...reviewRecordSection(signOff),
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

/** The whole assessment as data, for a GRC tool to ingest. */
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
  /** The internal approval recorded in the register, if any. Never a legal sign-off. */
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

export const JSON_EXPORT_VERSION = "1.0";

/**
 * The description is deliberately absent: it never leaves the browser, and a file a
 * person may email or upload to a GRC tool is exactly where it must not reappear.
 */
export function buildJsonExport(
  input: AssessmentInput,
  result: AssessmentResult,
  now = new Date(),
  signOff?: ReviewEvent,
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
    exportVersion: JSON_EXPORT_VERSION,
    generatedAt: now.toISOString(),
    assessment: {
      schemaVersion: result.schemaVersion,
      rulesVersion: result.rulesVersion,
      mappingVersion: result.mappingVersion,
      ...(result.obligationsVersion ? { obligationsVersion: result.obligationsVersion } : {}),
      controlMappingVersion: CONTROL_MAPPING_VERSION,
      controlMappingApprovalStatus: CONTROL_MAPPING_APPROVAL,
      controlMappingCheckedOn: CONTROL_MAPPING_CHECKED_ON,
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

/** Catalog versions a reader needs to reproduce an export. */
export function exportProvenance(result: AssessmentResult): string {
  const checked = result.obligationsCheckedOn ? `, citations checked ${formatCheckedOn(result.obligationsCheckedOn)}` : "";
  return `Rules v${result.rulesVersion}, recommendations v${result.mappingVersion}, `
    + `controls v${CONTROL_MAPPING_VERSION}${result.obligationsVersion ? `, obligations v${result.obligationsVersion}` : ""}${checked}.`;
}

// ---------------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------------

export type ExportFormat = "pdf" | "docx" | "json";
export type ExportKind = "dpia" | "cppa";

export const EXPORT_LABELS: Record<ExportKind, string> = {
  dpia: "DPIA (GDPR Article 35)",
  cppa: "California risk assessment (CPPA)",
};

const BUILDERS: Record<ExportKind, (input: AssessmentInput, result: AssessmentResult, signOff?: ReviewEvent) => ReportModel> = {
  dpia: buildDpiaModel,
  cppa: buildCppaModel,
};

const FILENAMES: Record<ExportKind, string> = {
  dpia: "dpia-gdpr-article-35",
  cppa: "cppa-risk-assessment",
};

/** Hands the browser a file without ever uploading one. */
function save(bytes: BlobPart, type: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Revoking immediately can cancel the download in some browsers; a tick is enough.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Builds and downloads one compliance export. Everything happens in the browser: the
 * assessment is already in memory, so no request is made and the description cannot
 * leave with it.
 */
export async function downloadComplianceExport(
  kind: ExportKind,
  format: ExportFormat,
  input: AssessmentInput,
  result: AssessmentResult,
  signal?: AbortSignal,
  signOff?: ReviewEvent,
): Promise<void> {
  if (signal?.aborted) return;
  const name = FILENAMES[kind];

  if (format === "json") {
    const json = JSON.stringify(buildJsonExport(input, result, new Date(), signOff), null, 2);
    if (!signal?.aborted) save(json, "application/json", `${name}.json`);
    return;
  }

  const model = BUILDERS[kind](input, result, signOff);

  if (format === "docx") {
    const { renderReportDocx, DOCX_MEDIA_TYPE } = await import("./docx-report");
    const bytes = await renderReportDocx(model);
    if (!signal?.aborted) save(bytes, DOCX_MEDIA_TYPE, `${name}.docx`);
    return;
  }

  const { renderAssessmentPdf } = await import("./report");
  const doc = await renderAssessmentPdf(model);
  if (!signal?.aborted) doc.save(`${name}.pdf`);
}
