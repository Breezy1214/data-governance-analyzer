import {
  AssessmentInput,
  AssessmentResult,
  CHOICE_FIELDS,
  CHOICE_QUESTIONS,
  ChoiceField,
  DATA_TYPE_LABELS,
  PURPOSE_LABELS,
  Obligation,
  QUESTION_LABELS,
  REGULATION_LABELS,
  Recommendation,
  RiskLevel,
  hasObligations,
  subjectLocationText,
} from "./assessment";
import { redactSensitiveData } from "./sensitive-data";
import type { SimulatedPlan } from "./simulation";
import { PALETTE, RISK_COLORS } from "./theme";
import type { ReviewEvent } from "./review";

// Built and rendered in the browser, never uploaded (docs/data-handling.md). buildReportModel is pure and omits internal rule ids.

export const DISCLAIMER =
  "This report is decision support, not legal advice. It does not determine compliance with HIPAA, PCI DSS, GDPR, CCPA/CPRA, or any other regulation. Specialist legal, privacy, and security review may still be required.";

// Attribution wording, shared by the app and the report so the two can't drift apart.
export const BASED_ON_LABEL = "Based on your answers";
export const EVERY_ASSESSMENT_LABEL = "Applies to every assessment.";
export const REFERENCE_HEADING = "Regulatory reference";

export type ReportSection = (
  | { heading: string; kind: "paragraph"; body: string }
  | { heading: string; kind: "pairs"; pairs: { label: string; value: string }[] }
  | { heading: string; kind: "list"; items: string[]; ordered?: boolean }
) & { newPage?: boolean };

export const SIMULATION_HEADING = "What-if simulation: not part of this assessment";
export const OBLIGATIONS_HEADING = "What the law requires";
export const NOT_A_LEGAL_OPINION =
  "That is not a legal opinion: an obligation can still apply for reasons this questionnaire does not ask about.";

export type ReportModel = {
  title: string;
  meta: { label: string; value: string }[];
  risk: { level: RiskLevel; score: number };
  sections: ReportSection[];
};

export function formatAssessedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

/** Catalog check dates have no time, so they are read as local dates to avoid shifting a day. */
export function formatCheckedOn(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

function recommendationText(item: Recommendation): string {
  const basis = item.basedOn.length ? `${BASED_ON_LABEL}: ${item.basedOn.join(", ")}.` : EVERY_ASSESSMENT_LABEL;
  const references = item.references.map((entry) =>
    `${REFERENCE_HEADING}: ${entry.statement} Source: ${entry.sourceTitle}, ${entry.sourceUrl}`);
  return [item.action, `Why this applies: ${item.rationale}`, basis, ...references].join(" ");
}

/**
 * One obligation flattened to a single list item. The PDF has no links, so each source is
 * spelled out in full: a reader with the paper copy must still be able to reach the statute.
 */
export function obligationText(item: Obligation): string {
  const sources = item.sources.map((source) => `Source: ${source.publisher}, ${source.title}, ${source.url}`);
  return [
    `${item.title}.`,
    item.summary,
    `Why it applies: ${item.whyItApplies}`,
    `Deadline: ${item.deadline}`,
    ...sources,
  ].join(" ");
}

/**
 * The legal obligations pages (SCRUM-33). Omitted for a result scored before
 * schema 3.1 carried them, so a reader never reads silence as "nothing applies".
 */
function obligationSections(result: AssessmentResult): ReportSection[] {
  if (!hasObligations(result)) return [];
  const { requiredObligations: required, recommendedObligations: recommended } = result;
  const intro: ReportSection = {
    heading: OBLIGATIONS_HEADING,
    kind: "paragraph",
    newPage: true,
    body: `${result.obligationsDisclaimer} Obligations catalog v${result.obligationsVersion}. `
      + `Citations checked ${formatCheckedOn(result.obligationsCheckedOn)}.`,
  };
  if (required.length === 0 && recommended.length === 0) {
    return [intro, {
      heading: "No documented assessment was triggered",
      kind: "paragraph",
      body: `No entry in this catalog version is triggered by these answers. ${NOT_A_LEGAL_OPINION}`,
    }];
  }
  const groups: [string, Obligation[]][] = [
    ["Required: the jurisdiction obliges a documented assessment", required],
    ["Recommended: advised, but not obligatory on these answers", recommended],
  ];
  return [intro, ...groups.filter(([, items]) => items.length > 0).map(([heading, items]): ReportSection => ({
    heading, kind: "list", ordered: true, items: items.map(obligationText),
  }))];
}

/** The recorded approval as label/value rows; `reviewer` names the first row. */
export function signOffPairs(approval: ReviewEvent, reviewer: string): { label: string; value: string }[] {
  return approval.actor_id ? [
    { label: reviewer, value: approval.actor_name },
    { label: "Reviewer account ID", value: approval.actor_id },
    { label: "Approved at", value: formatAssessedAt(approval.occurred_at) },
    { label: "Assessment version", value: `${approval.assessment_id} / ${approval.version}` },
    { label: "Decision comment", value: redactSensitiveData(approval.comment).trim() },
    { label: "Rubric and catalog", value: `${approval.rules_version} / ${approval.mapping_version}` },
  ] : [{ label: reviewer, value: "Not on record. This version was approved before sign-off records were kept." }];
}

function signOffSection(approval: ReviewEvent): ReportSection {
  return { heading: "Review sign-off", kind: "pairs", pairs: [
    { label: "Scope", value: "Approval applies to this saved assessment, not to a what-if simulation." },
    ...signOffPairs(approval, "Reviewer"),
  ] };
}

export function dataTypeText(input: AssessmentInput): string {
  return input.dataTypes.map((item) => DATA_TYPE_LABELS[item]).join(", ") || "None selected";
}

export function factorItems(result: AssessmentResult): string[] {
  return result.factors.length
    ? result.factors.map((factor) => `${factor.label} (+${factor.points})`)
    : ["No risk factors applied to this use case."];
}

export function buildReportModel(
  input: AssessmentInput,
  result: AssessmentResult,
  simulated: SimulatedPlan | null = null,
  signOff?: ReviewEvent,
): ReportModel {
  const sections: ReportSection[] = [
    {
      heading: "Questionnaire responses",
      kind: "pairs",
      pairs: [
        {
          label: "Information involved",
          value: dataTypeText(input),
        },
        { label: QUESTION_LABELS.purpose, value: PURPOSE_LABELS[input.purpose] },
        ...CHOICE_FIELDS.map((field) => ({ label: CHOICE_QUESTIONS[field].legend, value: answerLabel(field, input) })),
        {
          label: QUESTION_LABELS.regulations,
          value: input.regulations.map((item) => REGULATION_LABELS[item]).join(", ") || "Not answered",
        },
        {
          label: QUESTION_LABELS.subjectLocations,
          value: subjectLocationText(input.subjectLocations) || "Not answered",
        },
      ],
    },
    {
      heading: "Risk assessment",
      kind: "pairs",
      pairs: [
        { label: "Risk score", value: `${result.score} out of 100` },
        { label: "Risk level", value: result.level },
        { label: "Guidance", value: result.guidance },
      ],
    },
    {
      heading: "Contributing risk factors",
      kind: "list",
      items: factorItems(result),
    },
    {
      heading: "Recommended actions",
      kind: "list",
      ordered: true,
      items: result.recommendations.map(recommendationText),
    },
  ];

  const useCase = redactSensitiveData(input.description).trim();
  if (useCase) sections.unshift({ heading: "Use case", kind: "paragraph", body: useCase });

  if (result.limitations.length) {
    sections.push({
      heading: "Specialist review required",
      kind: "list",
      items: result.limitations,
    });
  }

  sections.push(...obligationSections(result));

  if (signOff) sections.push(signOffSection(signOff));
  if (simulated) sections.push(...simulationSections(simulated));

  sections.push({ heading: "Disclaimer", kind: "paragraph", body: DISCLAIMER });

  return {
    title: "Data Governance Readiness Assessment",
    meta: [
      { label: "Assessed", value: formatAssessedAt(result.assessedAt) },
      { label: "Scoring rules version", value: result.rulesVersion },
      { label: "Recommendation catalog version", value: result.mappingVersion },
      { label: "Catalog approval", value: result.mappingApprovalStatus === "approved" ? "Approved" : "Approval pending" },
      { label: "Sources checked", value: formatCheckedOn(result.sourcesCheckedOn) },
      ...(hasObligations(result) ? [{ label: "Obligations catalog version", value: result.obligationsVersion }] : []),
    ],
    risk: { level: result.level, score: result.score },
    sections,
  };
}

/** Starts a new page so the projection can't be mistaken for the assessed result. */
function simulationSections({ source, assessed, simulated, safeguards }: SimulatedPlan): ReportSection[] {
  const outcome = (item: { score: number; level: string }) => `${item.score} out of 100 (${item.level})`;
  return [
    {
      heading: SIMULATION_HEADING,
      kind: "paragraph",
      newPage: true,
      body: "This page is a projection, not an assessment, and nothing on it was saved. It shows how the score "
        + "would change if the safeguards below were in place and the matching answers changed. "
        + `The assessed score, ${outcome(assessed)}, remains the record of this assessment.`,
    },
    {
      heading: source === "selected" ? "Safeguards selected in the simulator" : "Suggested safeguard plan",
      kind: "list",
      ordered: true,
      items: safeguards.map((item) =>
        `${item.title}: removes ${item.points} points. New answer to "${item.question}": ${item.answer}.`),
    },
    {
      heading: "Simulated outcome",
      kind: "pairs",
      pairs: [
        { label: "Assessed score (the record)", value: outcome(assessed) },
        { label: "Simulated score", value: outcome(simulated) },
        { label: "Change", value: `${assessed.score - simulated.score} points lower` },
      ],
    },
  ];
}

export function answerLabel(field: ChoiceField, input: AssessmentInput): string {
  const options: Record<string, string> = CHOICE_QUESTIONS[field].options;
  return options[input[field]] ?? "Not answered";
}

const PAGE = { width: 595.28, height: 841.89 }; // A4 in points
const MARGIN = 56;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;
const LINE_HEIGHT = 14;

type Doc = import("jspdf").jsPDF;

const PDF_REPLACEMENTS: Record<string, string> = { "−": "-", "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "≠": "!=" };

/**
 * The PDF's standard fonts only cover WinAnsi (Latin-1 plus some punctuation), so anything else, such as a
 * minus sign, an arrow or an emoji pasted into a description, would print as garbage.
 */
export function toPdfText(text: string): string {
  return text
    .replace(/[−→←≥≤≠]/g, (char) => PDF_REPLACEMENTS[char])
    .replace(/[^\t\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/gu, "?");
}

function wrap(doc: Doc, text: string, width: number): string[] {
  return doc.splitTextToSize(toPdfText(text), width) as string[];
}

export async function renderAssessmentPdf(model: ReportModel): Promise<Doc> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });

  doc.setLanguage("en-US");
  // Title only: no author, keywords, or other metadata about the person.
  doc.setProperties({ title: model.title });

  let y = MARGIN;

  const newPage = () => {
    doc.addPage();
    y = MARGIN;
  };

  const space = (needed: number) => {
    if (y + needed > PAGE.height - MARGIN - 24) newPage();
  };

  const writeLines = (lines: string[], indent = 0) => {
    for (const line of lines) {
      space(LINE_HEIGHT);
      doc.text(line, MARGIN + indent, y);
      y += LINE_HEIGHT;
    }
  };

  doc.setTextColor(PALETTE.ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  writeLines(wrap(doc, model.title, CONTENT_WIDTH));
  y += 4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(PALETTE.muted);
  writeLines(model.meta.flatMap((item) => wrap(doc, `${item.label}: ${item.value}`, CONTENT_WIDTH)));
  y += 6;

  // Risk banner: the text label carries the level, so it never depends on colour.
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(RISK_COLORS[model.risk.level]);
  doc.text(`${model.risk.level} RISK · ${model.risk.score} / 100`, MARGIN, y);
  doc.setTextColor(PALETTE.ink);
  y += 14;
  doc.setDrawColor(PALETTE.line);
  doc.line(MARGIN, y, PAGE.width - MARGIN, y);
  y += 16;

  for (const section of model.sections) {
    if (section.newPage && y > MARGIN) newPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    const heading = wrap(doc, section.heading, CONTENT_WIDTH);
    // Keep the heading with the first lines of its content, so a heading never ends a page.
    space(LINE_HEIGHT * (heading.length + Math.min(firstBlockLines(doc, section), 3)) + 2);
    writeLines(heading);
    y += 2;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);

    if (section.kind === "paragraph") {
      writeLines(wrap(doc, section.body, CONTENT_WIDTH));
    } else if (section.kind === "pairs") {
      for (const pair of section.pairs) {
        doc.setFont("helvetica", "bold");
        writeLines(wrap(doc, pair.label, CONTENT_WIDTH));
        doc.setFont("helvetica", "normal");
        writeLines(wrap(doc, pair.value, CONTENT_WIDTH - 12), 12);
        y += 2;
      }
    } else {
      section.items.forEach((item, index) => {
        const marker = section.ordered ? `${index + 1}.` : "•";
        const lines = wrap(doc, item, CONTENT_WIDTH - 18);
        space(LINE_HEIGHT * Math.min(lines.length, 3));
        doc.text(marker, MARGIN, y);
        writeLines(lines, 18);
        y += 2;
      });
    }

    y += 12;
  }

  // Footer on every page, added last so the page count is final.
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(PALETTE.muted);
    doc.text("Decision support, not legal advice.", MARGIN, PAGE.height - MARGIN + 16);
    doc.text(`Page ${page} of ${pages}`, PAGE.width - MARGIN, PAGE.height - MARGIN + 16, { align: "right" });
  }

  return doc;
}

/** Lines in a section's first paragraph, answer, or list item, at body text size. */
function firstBlockLines(doc: Doc, section: ReportSection): number {
  const measure = (text: string, width: number) =>
    (doc.splitTextToSize(text, width, { fontSize: 11 }) as string[]).length;
  if (section.kind === "paragraph") return measure(section.body, CONTENT_WIDTH);
  if (section.kind === "pairs") return section.pairs.length ? 1 + measure(section.pairs[0].value, CONTENT_WIDTH - 12) : 0;
  return section.items.length ? measure(section.items[0], CONTENT_WIDTH - 18) : 0;
}

const REPORT_FILENAME = "data-governance-assessment.pdf";
export const REPORT_FAILED = "The report could not be generated. Try again.";

/** Throws on failure so the caller can show an error. */
export async function downloadAssessmentReport(
  input: AssessmentInput,
  result: AssessmentResult,
  simulated: SimulatedPlan | null = null,
  signal?: AbortSignal,
  signOff?: ReviewEvent,
): Promise<void> {
  if (signal?.aborted) return;
  const doc = await renderAssessmentPdf(buildReportModel(input, result, simulated, signOff));
  if (!signal?.aborted) doc.save(REPORT_FILENAME);
}
