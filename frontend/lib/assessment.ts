import { describeSensitiveFindings, findSensitiveData } from "./sensitive-data";

export const DATA_TYPE_LABELS = {
  names: "Names",
  emails: "Email addresses",
  phone: "Phone numbers",
  postal: "Postal addresses",
  device: "IP addresses or device IDs",
  adId: "Mobile advertising IDs",
  gov: "Government identifiers",
  health: "Health information",
  financial: "Financial information",
} as const;

export const PURPOSE_LABELS = {
  overlap: "Overlap analysis (finding records you have in common)",
  enrichment: "Data enrichment",
  healthResearch: "Patient or clinical research",
  fraud: "Fraud or anti-money-laundering checks",
  advertising: "Advertising audience or measurement",
  ai: "AI model training",
  analytics: "Internal analytics",
  other: "Other",
} as const;

export const REGULATION_LABELS = {
  gdpr: "GDPR or UK GDPR",
  hipaa: "HIPAA",
  ccpa: "CCPA/CPRA",
  none: "None of these",
  notSure: "Not sure",
} as const;

/**
 * Where the people in the data live. These keys are the jurisdictions the obligations
 * catalog can match on, so they must stay in step with the backend's SubjectLocation
 * literal and with docs/legal-obligations-v1.0.md. "Somewhere else" deliberately matches
 * no jurisdiction-specific entry, which is not a claim that none applies.
 */
export const SUBJECT_LOCATION_LABELS = {
  euEea: "European Union or EEA",
  uk: "United Kingdom",
  california: "California",
  otherUsStates: "Other US states",
  other: "Somewhere else",
  notSure: "Not sure",
} as const;

const YES_NO = { yes: "Yes", no: "No" } as const;
const YES_NO_UNSURE = { yes: "Yes", no: "No", notSure: "Not sure" } as const;

/** Single-answer questions. Wording is shared by the wizard and the downloadable report. */
export const CHOICE_QUESTIONS = {
  participants: {
    legend: "Who takes part in this work?",
    detail: "An outside organization is anyone beyond your own, such as a partner, vendor, agency, or research group.",
    options: { internal: "Internal teams only", onePartner: "One outside organization", multiplePartners: "Several outside organizations" },
  },
  environmentControl: {
    legend: "Who controls the environment and enforces the rules?",
    detail: "Think about who operates the system where the work happens, not who signed the contract.",
    options: { own: "Your organization", partner: "A partner", thirdParty: "A third-party platform", notSure: "Not sure" },
  },
  identifierProtection: {
    legend: "How will identifiers be protected when they are exchanged?",
    detail: "Identifiers are values that point to a person, such as an email address or government ID.",
    options: {
      notExchanged: "They are not exchanged",
      cleartext: "Not protected (readable values)",
      hashedTokenized: "Hashed or tokenized",
      encryptedDecrypted: "Encrypted, then decrypted by the recipient",
      cleanRoom: "Sent into a clean room",
      notSure: "Not sure",
    },
  },
  custodyChange: {
    legend: "Will identifiable or pseudonymous data end up in another party's custody?",
    detail: "Pseudonymous data has identifiers replaced, for example with hashes, but can still be linked back to a person.",
    options: YES_NO_UNSURE,
  },
  reusableKeys: {
    legend: "Will the same match key be reused across partners or over time?",
    detail: "A match key is the value used to find the same person in two datasets, such as a hashed email address.",
    options: YES_NO_UNSURE,
  },
  retainedArtifacts: {
    legend: "Will any party keep keys, hashes, tokens, or copies afterward?",
    detail: "Include anything kept by a vendor or platform operator after the work is done.",
    options: YES_NO_UNSURE,
  },
  smallResults: {
    legend: "Could a result involve so few people that someone can be singled out?",
    detail: "For example, a match that returns only a handful of people in a specific group.",
    options: YES_NO_UNSURE,
  },
  combined: {
    legend: "Will it be combined with other datasets?",
    detail: "Joining datasets can make someone identifiable even when neither set identified them on its own.",
    options: YES_NO,
  },
  secondaryUse: {
    legend: "Could it be reused beyond the purpose described?",
    detail: "Reuse means using the data later for something other than the purpose you described.",
    options: YES_NO,
  },
  identifierConsistency: {
    legend: "Are identifiers formatted consistently across sources?",
    detail: "For example, the same phone number format and address abbreviations in every dataset.",
    options: YES_NO_UNSURE,
  },
} as const;

export type ChoiceField = keyof typeof CHOICE_QUESTIONS;
export const CHOICE_FIELDS = Object.keys(CHOICE_QUESTIONS) as ChoiceField[];

/** Wording for the questions that aren't single-answer. */
export const QUESTION_LABELS = {
  dataTypes: "What information is involved?",
  purpose: "What is the intended use?",
  regulations: "Which rules may apply?",
  subjectLocations: "Where do the people in this data live?",
} as const;

export const QUESTION_COUNT = Object.keys(QUESTION_LABELS).length + CHOICE_FIELDS.length;

const ANSWER_LABELS: Record<string, Record<string, string>> = {
  dataTypes: DATA_TYPE_LABELS,
  purpose: PURPOSE_LABELS,
  regulations: REGULATION_LABELS,
  subjectLocations: SUBJECT_LOCATION_LABELS,
  ...Object.fromEntries(CHOICE_FIELDS.map((field) => [field, CHOICE_QUESTIONS[field].options])),
};

/** A question in the questionnaire's words, falling back to the field name for one it doesn't ask. */
export function questionLabel(field: string): string {
  if (field in QUESTION_LABELS) return QUESTION_LABELS[field as keyof typeof QUESTION_LABELS];
  if (field in CHOICE_QUESTIONS) return CHOICE_QUESTIONS[field as ChoiceField].legend;
  return field;
}

/** An answer in the questionnaire's words, so no option code ever reaches the screen. */
export function answerLabel(field: string, value: string | string[]): string {
  const labels = ANSWER_LABELS[field] ?? {};
  return (Array.isArray(value) ? value : [value]).map((item) => labels[item] ?? item).join(", ");
}

export type DataType = keyof typeof DATA_TYPE_LABELS;
export type Purpose = keyof typeof PURPOSE_LABELS;
export type Regulation = keyof typeof REGULATION_LABELS;
export type SubjectLocation = keyof typeof SUBJECT_LOCATION_LABELS;
export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";

export type AssessmentInput = {
  description: string;
  dataTypes: DataType[];
  purpose: Purpose;
  regulations: Regulation[];
  subjectLocations: SubjectLocation[];
} & { [Field in ChoiceField]: keyof (typeof CHOICE_QUESTIONS)[Field]["options"] | "" };

/** Answers still being filled in. The intended use stays empty until picked: a default would silently add points. */
export type DraftInput = Omit<AssessmentInput, "purpose"> & { purpose: Purpose | "" };

export type RiskFactor = {
  ruleId: string;
  category: string;
  label: string;
  points: number;
};

export type Reference = {
  publisher: string;
  statement: string;
  sourceTitle: string;
  sourceUrl: string;
};

export type Recommendation = {
  id: string;
  priority: number;
  title: string;
  action: string;
  rationale: string;
  basedOn: string[];
  references: Reference[];
};

export type ObligationSource = {
  publisher: string;
  title: string;
  url: string;
};

/** One documented assessment a jurisdiction requires or recommends. */
export type Obligation = {
  id: string;
  status: string;
  title: string;
  summary: string;
  whyItApplies: string;
  deadline: string;
  sources: ObligationSource[];
};

export type AssessmentResult = {
  schemaVersion: string;
  rulesVersion: string;
  apiVersion: string;
  mappingVersion: string;
  mappingApprovalStatus: "pending" | "approved";
  sourcesCheckedOn: string;
  score: number;
  level: RiskLevel;
  guidance: string;
  factors: RiskFactor[];
  /** The heaviest single rule in `rulesVersion`; factor bars are drawn against it. Absent on results saved before the API sent it. */
  maxFactorPoints?: number;
  recommendations: Recommendation[];
  limitations: string[];
  assessedAt: string;
  /**
   * Legal obligations arrived in schema 3.1. They are absent on results saved
   * before the API sent them, so every reader must treat them as optional.
   */
  obligationsVersion?: string;
  obligationsCheckedOn?: string;
  obligationsDisclaimer?: string;
  requiredObligations?: Obligation[];
  recommendedObligations?: Obligation[];
};

/** A result scored under 3.1 or later. isAssessmentResult guarantees the obligation fields arrive together. */
export type ResultWithObligations = AssessmentResult & Required<Pick<AssessmentResult,
  "obligationsVersion" | "obligationsCheckedOn" | "obligationsDisclaimer" | "requiredObligations" | "recommendedObligations">>;

export function hasObligations(result: AssessmentResult): result is ResultWithObligations {
  return result.obligationsVersion !== undefined;
}

export function subjectLocationText(locations: SubjectLocation[]): string {
  return locations.map((item) => SUBJECT_LOCATION_LABELS[item]).join(", ");
}

export const EMPTY_INPUT: DraftInput = {
  description: "",
  dataTypes: [],
  purpose: "",
  regulations: [],
  subjectLocations: [],
  ...(Object.fromEntries(CHOICE_FIELDS.map((field) => [field, ""])) as Record<ChoiceField, "">),
};

export const DESCRIPTION_MAX_LENGTH = 1000;
export const RISK_THRESHOLDS = { lowMax: 29, mediumMax: 59 } as const;

export function isRiskLevel(value: unknown): value is RiskLevel {
  return value === "LOW" || value === "MEDIUM" || value === "HIGH";
}

export function riskLevelFor(score: number): RiskLevel {
  return score <= RISK_THRESHOLDS.lowMax ? "LOW" : score <= RISK_THRESHOLDS.mediumMax ? "MEDIUM" : "HIGH";
}

/**
 * Toggles one checkbox in a multi-select where some answers stand alone.
 * Picking an exclusive answer clears the rest, and picking anything else drops it.
 * The API rejects those combinations, so the UI must not offer them.
 */
function toggleExclusive<T extends string>(current: T[], item: T, exclusive: readonly T[]): T[] {
  if (current.includes(item)) return current.filter((value) => value !== item);
  if (exclusive.includes(item)) return [item];
  return [...current.filter((value) => !exclusive.includes(value)), item];
}

/** "None of these" and "Not sure" replace any other selection, and vice versa. */
export function toggleRegulation(current: Regulation[], item: Regulation): Regulation[] {
  return toggleExclusive(current, item, ["none", "notSure"]);
}

/** "Not sure" stands alone: a jurisdiction we are unsure of cannot also be a known one. */
export function toggleSubjectLocation(current: SubjectLocation[], item: SubjectLocation): SubjectLocation[] {
  return toggleExclusive(current, item, ["notSure"]);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasUniqueValues(values: string[]): boolean {
  return new Set(values).size === values.length;
}

function isSelectionOf(value: unknown, labels: object): boolean {
  return isStringArray(value)
    && value.every((item) => Object.hasOwn(labels, item))
    && hasUniqueValues(value);
}

export function isDraftInput(value: unknown): value is DraftInput {
  if (!isRecord(value)) return false;
  return typeof value.description === "string" && value.description.length <= DESCRIPTION_MAX_LENGTH
    && isSelectionOf(value.dataTypes, DATA_TYPE_LABELS)
    && isSelectionOf(value.regulations, REGULATION_LABELS)
    && isSelectionOf(value.subjectLocations, SUBJECT_LOCATION_LABELS)
    && CHOICE_FIELDS.every((field) => value[field] === ""
      || (typeof value[field] === "string" && Object.hasOwn(CHOICE_QUESTIONS[field].options, value[field])))
    && (value.purpose === "" || isPurpose(value.purpose));
}

function isPurpose(value: unknown): value is Purpose {
  return typeof value === "string" && Object.hasOwn(PURPOSE_LABELS, value);
}

/** Fills answers added after a draft or row was stored (subjectLocations in 3.1), so older ones still load. */
export function withInputDefaults(value: unknown): unknown {
  return isRecord(value) ? { ...EMPTY_INPUT, ...value } : value;
}

export function isAssessmentInput(value: unknown): value is AssessmentInput {
  return isDraftInput(value) && isPurpose(value.purpose);
}

export function validateDescription(value: string): string | null {
  const length = value.trim().length;
  if (length === 0) return "Describe the proposed data use case before continuing.";
  const sensitive = sensitiveDataMessage(value);
  if (sensitive) return sensitive;
  if (length < 20) return "Add a little more detail—include the data, who will use it, and why.";
  if (length > DESCRIPTION_MAX_LENGTH) {
    return `Keep the description to ${DESCRIPTION_MAX_LENGTH.toLocaleString("en-US")} characters or fewer.`;
  }
  return null;
}

/** Describe the kinds of data involved, never the data itself. Null when nothing personal was found. */
function sensitiveDataMessage(value: string): string | null {
  const findings = findSensitiveData(value);
  if (findings.length === 0) return null;
  return `Remove personal or confidential details before continuing. This description contains ${describeSensitiveFindings(findings)}. Describe the kinds of data instead, such as “customer email addresses.”`;
}

export function validateQuestions(input: DraftInput): string | null {
  if (input.dataTypes.length === 0) return "Select at least one type of information.";
  if (!input.purpose) return "Choose the intended use before assessing the use case.";
  if (input.regulations.length === 0) return "Select the rules that may apply, or choose Not sure.";
  if (input.subjectLocations.length === 0) {
    return "Select where the people in this data live, or choose Not sure.";
  }
  if (CHOICE_FIELDS.some((field) => !input[field])) {
    return "Answer every question before assessing the use case. Choose Not sure if you don't know yet.";
  }
  return null;
}

/** The draft as scoreable answers, or null while any question is unanswered. */
export function completeAnswers(draft: DraftInput): AssessmentInput | null {
  return validateQuestions(draft) === null && isAssessmentInput(draft) ? draft : null;
}

/** 3.1 added subjectLocations. Results scored under 3.0 stay readable: see isAssessmentResult. */
const SCHEMA_VERSION = "3.1";
const READABLE_SCHEMA_VERSIONS = ["3.0", SCHEMA_VERSION];
/** Longer than the server's own wait for the API (backend-proxy.ts), so its error reaches the browser first. */
export const ASSESSMENT_TIMEOUT_MS = 65_000;

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isRiskFactor(value: unknown): value is RiskFactor {
  if (!isRecord(value)) return false;
  return typeof value.ruleId === "string" && typeof value.category === "string"
    && typeof value.label === "string" && typeof value.points === "number"
    && Number.isInteger(value.points) && value.points >= 0;
}

/** Sources render as links, so only HTTPS destinations are accepted. */
function isHttpsUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("https://");
}

function isReference(value: unknown): value is Reference {
  return isRecord(value)
    && isNonEmptyString(value.publisher)
    && isNonEmptyString(value.statement)
    && isNonEmptyString(value.sourceTitle)
    && isHttpsUrl(value.sourceUrl);
}

function isRecommendation(value: unknown): value is Recommendation {
  return isRecord(value)
    && isNonEmptyString(value.id)
    && typeof value.priority === "number" && Number.isInteger(value.priority) && value.priority >= 1
    && isNonEmptyString(value.title)
    && isNonEmptyString(value.action)
    && isNonEmptyString(value.rationale)
    && isStringArray(value.basedOn)
    && Array.isArray(value.references) && value.references.every(isReference);
}

function isObligationSource(value: unknown): value is ObligationSource {
  return isRecord(value)
    && isNonEmptyString(value.publisher)
    && isNonEmptyString(value.title)
    && isHttpsUrl(value.url);
}

function isObligation(value: unknown): value is Obligation {
  return isRecord(value)
    && isNonEmptyString(value.id)
    && isNonEmptyString(value.status)
    && isNonEmptyString(value.title)
    && isNonEmptyString(value.summary)
    && isNonEmptyString(value.whyItApplies)
    && isNonEmptyString(value.deadline)
    // Some entries cite no statute because they make no legal claim, such as a prompt to
    // confirm the jurisdiction. The backend refuses entries whose citations are unverified.
    && Array.isArray(value.sources) && value.sources.every(isObligationSource);
}

/** Obligations are absent on results saved under schema 3.0; present ones must be well formed. */
function hasValidObligations(value: Record<string, unknown>): boolean {
  const lists = [value.requiredObligations, value.recommendedObligations];
  if (lists.every((list) => list === undefined)) {
    return value.obligationsVersion === undefined;
  }
  if (!lists.every((list) => Array.isArray(list) && list.every(isObligation))) return false;
  const ids = lists.flat().map((item) => (item as Obligation).id);
  return isNonEmptyString(value.obligationsVersion)
    && isNonEmptyString(value.obligationsDisclaimer)
    && typeof value.obligationsCheckedOn === "string"
    && Number.isFinite(Date.parse(value.obligationsCheckedOn))
    // The same duty must not be both required and recommended.
    && hasUniqueValues(ids);
}

/** The backend owns recommendation content; the client checks shape and internal consistency only. */
export function isAssessmentResult(value: unknown): value is AssessmentResult {
  if (!isRecord(value)) return false;
  const basicShape = READABLE_SCHEMA_VERSIONS.includes(value.schemaVersion as string)
    && typeof value.rulesVersion === "string"
    && typeof value.apiVersion === "string"
    && typeof value.mappingVersion === "string"
    && (value.mappingApprovalStatus === "pending" || value.mappingApprovalStatus === "approved")
    && typeof value.sourcesCheckedOn === "string" && Number.isFinite(Date.parse(value.sourcesCheckedOn))
    && typeof value.score === "number" && Number.isInteger(value.score) && value.score >= 0 && value.score <= 100
    && isRiskLevel(value.level)
    && typeof value.guidance === "string"
    && Array.isArray(value.factors) && value.factors.every(isRiskFactor)
    && (value.maxFactorPoints === undefined
      || (typeof value.maxFactorPoints === "number" && Number.isInteger(value.maxFactorPoints) && value.maxFactorPoints >= 1))
    && isStringArray(value.limitations)
    && Array.isArray(value.recommendations) && value.recommendations.every(isRecommendation)
    && typeof value.assessedAt === "string" && Number.isFinite(Date.parse(value.assessedAt))
    && hasValidObligations(value);
  if (!basicShape) return false;

  const factors = value.factors as RiskFactor[];
  const recommendations = value.recommendations as Recommendation[];
  const score = value.score as number;
  const rawScore = factors.reduce((sum, factor) => sum + factor.points, 0);

  const maxFactorPoints = value.maxFactorPoints as number | undefined;

  return hasUniqueValues(factors.map((factor) => factor.ruleId))
    && factors.every((factor) => maxFactorPoints === undefined || factor.points <= maxFactorPoints)
    && score === Math.min(100, rawScore)
    && value.level === riskLevelFor(score)
    && hasUniqueValues(recommendations.map((item) => item.id))
    && recommendations.every((item, index) => item.priority === index + 1);
}

export type SavedVersion = { assessmentId: string; version: number };

/**
 * `saved` is undefined when the endpoint never saves (demo mode), and null when saving was attempted and failed.
 */
export type AssessmentOutcome = { result: AssessmentResult; saved?: SavedVersion | null };

export function isSavedVersion(value: unknown): value is SavedVersion {
  return isRecord(value) && typeof value.assessmentId === "string"
    && typeof value.version === "number" && Number.isInteger(value.version) && value.version >= 1;
}

export class AssessmentServiceError extends Error {
  constructor(public readonly status: number) {
    super(`Assessment service returned ${status}`);
    this.name = "AssessmentServiceError";
  }
}

/**
 * Only the fields the rubric uses leave the browser. The free-text
 * description stays client-side for the on-screen record and report.
 */
export function toScoringPayload(input: AssessmentInput): Omit<AssessmentInput, "description"> {
  const { dataTypes, purpose, regulations, subjectLocations } = input;
  const answers = Object.fromEntries(CHOICE_FIELDS.map((field) => [field, input[field]]));
  // Unanswered locations (answers saved under 3.0) are left out so the API applies its "notSure" default.
  const locations = subjectLocations.length > 0 ? { subjectLocations } : {};
  return { dataTypes, purpose, regulations, ...locations, ...answers } as Omit<AssessmentInput, "description">;
}

/** The JSON body every scoring endpoint accepts. */
export function scoringBody(input: AssessmentInput): string {
  return JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...toScoringPayload(input) });
}

export const ASSESSMENTS_ENDPOINT = "/api/assessments";

/** POSTs the scored answers to a scoring endpoint and returns its JSON once `isValid` accepts it. */
export async function postScoring<T>(input: AssessmentInput, endpoint: string,
  isValid: (value: unknown) => value is T, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  const timeout = setTimeout(abort, ASSESSMENT_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: scoringBody(input),
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw new AssessmentServiceError(response.status);
    const body: unknown = await response.json().catch(() => undefined);
    if (!isValid(body)) throw new Error("Assessment service returned an invalid response");
    return body;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

export async function requestAssessment(input: AssessmentInput, signal?: AbortSignal,
  endpoint = ASSESSMENTS_ENDPOINT): Promise<AssessmentOutcome> {
  const { saved, ...scored } = await postScoring(input, endpoint, isAssessmentResult, signal) as AssessmentResult & { saved?: unknown };
  return { result: scored, saved: saved === undefined ? undefined : isSavedVersion(saved) ? saved : null };
}
