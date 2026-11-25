import type { ChoiceField, DataType, Purpose, Regulation, SubjectLocation } from "./assessment";
import { findSensitiveData, type SensitiveKind } from "./sensitive-data";

/**
 * Drafts questionnaire answers from the plain-language description (SCRUM-32).
 *
 * Deterministic keyword and pattern rules only — no model, no network. The description
 * never leaves the browser (docs/data-handling.md), and the same text always yields the
 * same draft, which is what lets the fixture corpus assert on it.
 *
 * Every suggestion is a draft the user must confirm. Nothing here reaches the scoring
 * API: the wizard writes a suggestion into the answers only once a human accepts it.
 */

/** How far the text goes beyond a bare keyword toward actually stating the answer. */
export type MatchStrength = "strong" | "weak";

/** The span of description text a suggestion was drawn from, so the UI can highlight it. */
export type Evidence = { start: number; end: number; text: string };

export type PrefillField = "dataTypes" | "purpose" | "regulations" | "subjectLocations" | ChoiceField;

export type Suggestion = {
  field: PrefillField;
  /** An array for the multi-select questions, a single option key for the rest. */
  value: string | string[];
  strength: MatchStrength;
  /** Empty when the suggestion comes from the absence of any signal; see INFERRED_*. */
  evidence: Evidence[];
};

/** Long pastes are bounded before scanning, matching the detector's own limit. */
const MAX_SCAN_LENGTH = 20_000;

type Rule<V extends string> = {
  value: V;
  strength: MatchStrength;
  /** Matched against the description. The first rule that matches a single-answer
   *  question wins, so rules are ordered most specific first. */
  patterns: RegExp[];
};

/**
 * Words that reverse the clause they sit in. Without this, "nothing is retained"
 * matches the retention rule and drafts "yes" — the opposite of what it says, and
 * labelled as stated outright.
 */
const NEGATION = /\b(no|not|never|nothing|none|without|cannot|can't|won't|wont|don't|dont|doesn't|doesnt|isn't|isnt|aren't|arent|neither|nor)\b/i;

/**
 * A clause ends at punctuation or a conjunction, so a negation in one clause cannot
 * reach into the next: "we do not use a vendor, and we will retain copies" retains.
 */
const CLAUSE_BREAK = /[.!?;:,]|\b(and|but|however|although|though|while|whereas)\b/gi;

/** Whether the words governing this match negate it. */
function isNegated(text: string, start: number): boolean {
  const window = text.slice(Math.max(0, start - 80), start);
  CLAUSE_BREAK.lastIndex = 0;
  let clauseStart = 0;
  for (let hit = CLAUSE_BREAK.exec(window); hit; hit = CLAUSE_BREAK.exec(window)) {
    clauseStart = hit.index + hit[0].length;
  }
  return NEGATION.test(window.slice(clauseStart));
}

function firstMatch(text: string, patterns: RegExp[]): Evidence | null {
  for (const pattern of patterns) {
    // Rules are authored without /g so lastIndex cannot leak between calls.
    const found = pattern.exec(text);
    // A negated match is not weaker evidence, it is evidence of the opposite, so it is
    // dropped rather than downgraded. Another rule may still match the same sentence.
    if (found && !isNegated(text, found.index)) {
      return { start: found.index, end: found.index + found[0].length, text: found[0] };
    }
  }
  return null;
}

/** The first rule that matches, with the span that matched it. Order is significance. */
function pickOne<V extends string>(text: string, rules: Rule<V>[]): { value: V; strength: MatchStrength; evidence: Evidence } | null {
  for (const rule of rules) {
    const evidence = firstMatch(text, rule.patterns);
    if (evidence) return { value: rule.value, strength: rule.strength, evidence };
  }
  return null;
}

/** Every rule that matches, for the questions that take more than one answer. */
function pickAll<V extends string>(text: string, rules: Rule<V>[]): { values: V[]; strength: MatchStrength; evidence: Evidence[] } {
  const values: V[] = [];
  const evidence: Evidence[] = [];
  let strength: MatchStrength = "weak";
  for (const rule of rules) {
    const found = firstMatch(text, rule.patterns);
    if (!found || values.includes(rule.value)) continue;
    values.push(rule.value);
    evidence.push(found);
    if (rule.strength === "strong") strength = "strong";
  }
  return { values, strength, evidence };
}

// ---------------------------------------------------------------------------
// Rules
//
// Patterns describe how people write about these things, not the regulations.
// Keep them narrow: a false "yes" on a scored question silently inflates the
// score, which is worse than leaving the question blank for the user to answer.
// ---------------------------------------------------------------------------

const DATA_TYPE_RULES: Rule<DataType>[] = [
  { value: "health", strength: "strong", patterns: [/\b(patient|clinical|medical|health|diagnos\w*|prescription|treatment|visit reasons?|appointment histor\w+)\b/i] },
  { value: "gov", strength: "strong", patterns: [/\b(social security|ssn|passport|driver'?s licen[cs]e|national id|government id)\w*\b/i] },
  // "credit card partner" names a company, not the data, so require the data word.
  { value: "financial", strength: "strong", patterns: [/\b(card numbers?|payment card|bank account|account numbers?|transaction histor\w+|financial (data|information|records|details))\b/i] },
  { value: "emails", strength: "strong", patterns: [/\be-?mail\w*\b/i] },
  { value: "phone", strength: "strong", patterns: [/\b(phone numbers?|telephone|mobile numbers?)\b/i] },
  { value: "postal", strength: "strong", patterns: [/\b(mailing address\w*|postal address\w*|street address\w*|home address\w*|post ?codes?|zip ?codes?)\b/i] },
  { value: "adId", strength: "strong", patterns: [/\b(advertising id\w*|mobile ad id|maid|idfa|gaid)\b/i] },
  { value: "device", strength: "strong", patterns: [/\b(ip addresses|ip address|device id\w*|cookie id\w*|device identifiers?)\b/i] },
  { value: "names", strength: "weak", patterns: [/\b(full names?|customer names?|patient names?|people'?s names?|first and last name)\b/i] },
];

/** A literal value in the text is direct evidence of its kind, not just a mention. */
const KIND_TO_DATA_TYPE: Partial<Record<SensitiveKind, DataType>> = {
  email: "emails",
  phone: "phone",
  address: "postal",
  deviceId: "device",
  ipAddress: "device",
  governmentId: "gov",
  bankAccount: "financial",
  card: "financial",
  name: "names",
};

const PURPOSE_RULES: Rule<Purpose>[] = [
  { value: "ai", strength: "strong", patterns: [/\b(train\w*\s+(an?\s+)?(ai|ml|machine[- ]learning)?\s*model|ai model|machine[- ]learning model|model training)\b/i] },
  { value: "healthResearch", strength: "strong", patterns: [/\b(clinical (research|trial|study)|patient research|research study)\b/i] },
  { value: "fraud", strength: "strong", patterns: [/\b(fraud|anti-?money[- ]laundering|\baml\b|sanctions screening)\b/i] },
  // Checked before advertising: a joint campaign still starts as an overlap check.
  { value: "overlap", strength: "strong", patterns: [/\b(overlap|customers (it|we|they) shares?|shared customers|records .{0,20}in common|find the customers|match(ing)? (customers|records)|audience overlap)\b/i] },
  { value: "enrichment", strength: "strong", patterns: [/\b(enrich\w*|append\w* (data|attributes)|third-party data to enhance)\b/i] },
  { value: "advertising", strength: "strong", patterns: [/\b(advertis\w+|ad targeting|audience (measurement|building)|media measurement)\b/i] },
  { value: "analytics", strength: "strong", patterns: [/\b(dashboard|analytics|reporting|how many|monthly report|internal metrics|counts? (by|of))\b/i] },
];

const PARTICIPANT_RULES: Rule<"internal" | "onePartner" | "multiplePartners">[] = [
  { value: "multiplePartners", strength: "strong", patterns: [/\b(several (outside |external )?(organi\w+|partners|vendors|companies)|multiple (partners|vendors|organi\w+)|three (or more )?(parties|companies))\b/i] },
  { value: "onePartner", strength: "strong", patterns: [/\b(outside (software )?vendor|external vendor|third-party vendor|a partner\b|card partner|co-branded|both companies|another (company|organi\w+)|partner (so|who|that)|research partner)\b/i] },
  { value: "internal", strength: "strong", patterns: [/\b(internal (staff|teams?|only|use)|in-house|our own (team|staff)|stays? internal|only (our|internal))\b/i] },
];

const ENVIRONMENT_RULES: Rule<"own" | "partner" | "thirdParty" | "notSure">[] = [
  { value: "thirdParty", strength: "strong", patterns: [/\b(third-?party (clean room|platform|service|system)|clean ?room|external platform|saas platform)\b/i] },
  { value: "own", strength: "strong", patterns: [/\b(our own (data warehouse|environment|systems?|infrastructure|platform)|stays? in our own|on-premises?|in-house (system|environment))\b/i] },
  // "its own platform" is the vendor's, not ours; our side always says "our".
  { value: "partner", strength: "strong", patterns: [/\b(host\w* (them |it |the data )?on its own|the vendor'?s (platform|environment|system)|partner'?s (environment|system|platform)|on (its|their) own platform)\b/i] },
];

const IDENTIFIER_PROTECTION_RULES: Rule<"notExchanged" | "cleartext" | "hashedTokenized" | "encryptedDecrypted" | "cleanRoom" | "notSure">[] = [
  { value: "cleanRoom", strength: "strong", patterns: [/\bclean ?room\b/i] },
  { value: "encryptedDecrypted", strength: "strong", patterns: [/\b(encrypt\w*.{0,40}decrypt\w*|decrypted by the (recipient|partner|vendor))\b/i] },
  { value: "hashedTokenized", strength: "strong", patterns: [/\b(hash\w*|tokeni[sz]\w*|pseudonymi[sz]\w*)\b/i] },
  { value: "cleartext", strength: "strong", patterns: [/\b(readable (records|values|identifiers|form|data)|in the clear|clear ?text|plain ?text|unencrypted|raw identifiers)\b/i] },
  { value: "notExchanged", strength: "strong", patterns: [/\b(not (be )?(exchanged|shared)|never leaves? (our|the)|no identifiers (are )?(shared|exchanged)|stays? in our own|only shows? aggregated)\b/i] },
];

/**
 * Where the people in the data live. Three things make this narrower than it looks:
 *
 * 1. The UK is its own answer, not part of the EU/EEA. Lumping them together would hand
 *    the obligations catalog a jurisdiction the user never chose.
 * 2. A place only counts when the sentence is about residence. "Our vendor is based in
 *    California" says where a company sits, not where its customers live, and the two are
 *    routinely different.
 * 3. Naming a regulation is not naming a place. "We must comply with GDPR" is a belief
 *    about the law; this question asks a fact about people, and the obligations catalog
 *    turns the answer back into law. Reading one from the other closes that loop.
 *
 * There is no fallback. An unnamed jurisdiction stays unanswered.
 */
const RESIDENCE = /\b(live|lives|living|reside|resides|residing|residents?|based|located|customers?|consumers?|users?|members?|patients?|employees?|people|subjects?|individuals?|population)\b/i;

/** The sentence around a match, used to ask what the place is being said about. */
function sentenceAround(text: string, start: number): string {
  const from = Math.max(0, text.lastIndexOf(".", start) + 1);
  const dot = text.indexOf(".", start);
  return text.slice(from, dot === -1 ? text.length : dot);
}

/**
 * True when the place at `start` is where a third party sits rather than where people
 * live: "our vendor is based in California", "the partner is a German company".
 */
function describesAnOrganisation(text: string, start: number): boolean {
  const before = text.slice(Math.max(0, start - 60), start);
  const clause = before.split(/[.;,]/).at(-1) ?? before;
  return /\b(vendor|partner|supplier|processor|provider|company|firm|agency|platform|office|headquarters|servers?|data ?cent(er|re)s?)\b/i.test(clause)
    && !/\b(customers?|consumers?|users?|members?|patients?|employees?|people|subjects?)\b/i.test(clause);
}

const SUBJECT_LOCATION_RULES: Rule<SubjectLocation>[] = [
  // Checked before euEea so "the United Kingdom" is never swallowed by a Europe pattern.
  { value: "uk", strength: "strong", patterns: [/\b(united kingdom|\buk\b|britain|british|england|scotland|wales|northern ireland)\b/i] },
  { value: "euEea", strength: "strong", patterns: [/\b(european union|\beu\b|\beea\b|european economic area|ireland|germany|german|france|french|spain|spanish|netherlands|dutch|italy|italian|poland|sweden|denmark|belgium|austria|portugal|finland)\b/i] },
  { value: "california", strength: "strong", patterns: [/\bcalifornia\w*\b/i] },
  { value: "otherUsStates", strength: "strong", patterns: [/\b(virginia|colorado|connecticut|texas|oregon|minnesota|indiana|kentucky|rhode island|new york|us states?|united states|u\.s\.a?\.?)\b/i] },
  { value: "other", strength: "strong", patterns: [/\b(canada|canadian|australia|brazil|japan|india|singapore|south africa|mexico|switzerland|norway)\b/i] },
];

/** Locations, keeping only the places the text says people actually live in. */
function suggestSubjectLocations(text: string): Suggestion | null {
  const values: SubjectLocation[] = [];
  const evidence: Evidence[] = [];

  for (const rule of SUBJECT_LOCATION_RULES) {
    const found = firstMatch(text, rule.patterns);
    if (!found || values.includes(rule.value)) continue;
    if (describesAnOrganisation(text, found.start)) continue;
    // The sentence has to be about people somewhere, not just mention a country.
    if (!RESIDENCE.test(sentenceAround(text, found.start))) continue;
    values.push(rule.value);
    evidence.push(found);
  }

  if (values.length === 0) return null;
  return suggestion("subjectLocations", values, "strong", evidence);
}

const REGULATION_RULES: Rule<Regulation>[] = [
  { value: "hipaa", strength: "strong", patterns: [/\b(hipaa|protected health information|\bphi\b|patient|clinic\w*|medical records?)\b/i] },
  { value: "gdpr", strength: "strong", patterns: [/\b(gdpr|european union|\beu\b|\beea\b|europe\w*|united kingdom|\buk\b)\b/i] },
  { value: "ccpa", strength: "strong", patterns: [/\b(ccpa|cpra|california)\b/i] },
];

type YesNo = "yes" | "no";
type YesNoUnsure = "yes" | "no" | "notSure";

const CUSTODY_RULES: Rule<YesNoUnsure>[] = [
  { value: "yes", strength: "strong", patterns: [/\b(keep cop\w+|would receive|sent to (an? )?(outside|external|partner|vendor)|hand(ed|s)? over|take custody|transfer\w* to (a|an|the) (partner|vendor))\b/i] },
  { value: "no", strength: "strong", patterns: [/\b(stays? in our own|never leaves? (our|the)|no data (is )?(sent|shared)|internal only|nothing (is )?(sent|shared))\b/i] },
];

const REUSABLE_KEY_RULES: Rule<YesNoUnsure>[] = [
  { value: "yes", strength: "strong", patterns: [/\b(same (match )?key .{0,30}reused|reused for future|same key (across|for)|persistent (key|identifier)|stable hash)\b/i] },
  { value: "no", strength: "strong", patterns: [/\b(single-?use|one-?time (key|token)|salted per|new key (each|per)|rotate\w* keys?)\b/i] },
];

const RETAINED_RULES: Rule<YesNoUnsure>[] = [
  { value: "yes", strength: "strong", patterns: [/\b(keep cop\w+|keeps? .{0,30}after|retain\w*|copies after|hold on to)\b/i] },
  { value: "no", strength: "strong", patterns: [/\b(delet\w+ (after|on completion)|destroy\w*|no copies|nothing (is )?retained|purge\w*)\b/i] },
];

const SMALL_RESULT_RULES: Rule<YesNoUnsure>[] = [
  { value: "yes", strength: "strong", patterns: [/\b(small (group|cohort|number|cell)|handful|few people|singled out|fewer than \d+)\b/i] },
  { value: "no", strength: "strong", patterns: [/\b(aggregated?|aggregate counts?|only counts|thousands|large (population|cohort))\b/i] },
];

const COMBINED_RULES: Rule<YesNo>[] = [
  { value: "yes", strength: "strong", patterns: [/\b(combin\w+ (with|it with)|join\w* (with|to) (other|another|a second)|merg\w+ (with|into)|link\w* (with|to) other (data|datasets?))\b/i] },
];

const SECONDARY_USE_RULES: Rule<YesNo>[] = [
  // Deliberately requires the data (not a key) to be what gets reused, so
  // "the same match key would be reused" is not read as a secondary use.
  { value: "yes", strength: "strong", patterns: [/\b((data|records|information)\b.{0,40}\b(reused|used for other|repurposed)|secondary use|other purposes|beyond the (stated |original )?purpose)\b/i] },
];

const CONSISTENCY_RULES: Rule<YesNoUnsure>[] = [
  { value: "yes", strength: "strong", patterns: [/\b(consistent\w* format\w*|same format|standardi[sz]ed|normali[sz]ed|cleaned and standardi[sz]ed)\b/i] },
  { value: "no", strength: "strong", patterns: [/\b(inconsistent|different formats?|messy (data|formats?)|varying formats?)\b/i] },
];

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

/**
 * Questions with a "Not sure" option. When nothing in the text answers one of these,
 * "Not sure" is offered: it is an honest reading of silence and the person still has to
 * accept it. Questions with only yes and no get no draft at all, because there is no way
 * to say "unknown" in their answers and guessing one would invent a safeguard.
 *
 * This replaces an earlier set of quiet defaults that answered "no" to retention, reuse,
 * combination and small results whenever the description said nothing. A vague use case
 * came out looking low risk, and Accept all copied those guesses into the scored answers.
 */
const UNSURE_WHEN_UNSTATED: PrefillField[] = [
  "custodyChange",
  "reusableKeys",
  "retainedArtifacts",
  "smallResults",
  "identifierConsistency",
];

function suggestion(field: PrefillField, value: string | string[], strength: MatchStrength, evidence: Evidence[]): Suggestion {
  return { field, value, strength, evidence };
}

/** The data types named in the text, plus any whose actual values appear in it. */
function suggestDataTypes(text: string): Suggestion | null {
  const named = pickAll(text, DATA_TYPE_RULES);
  const values = [...named.values];
  const evidence = [...named.evidence];

  for (const finding of findSensitiveData(text)) {
    const mapped = KIND_TO_DATA_TYPE[finding.kind];
    if (!mapped || values.includes(mapped)) continue;
    values.push(mapped);
    evidence.push({ start: finding.start, end: finding.end, text: text.slice(finding.start, finding.end) });
  }

  if (values.length === 0) return null;
  return suggestion("dataTypes", values, named.strength, evidence);
}

/** Replaces a field's draft unless the text stated it outright. */
function softSet(out: Suggestion[], field: PrefillField, value: string, evidence: Evidence[]): void {
  const existing = out.find((item) => item.field === field);
  if (existing?.strength === "strong") return;
  const next = suggestion(field, value, "weak", evidence);
  if (existing) out[out.indexOf(existing)] = next;
  else out.push(next);
}

/**
 * Relationships between answers that no single keyword can express. Each is a domain
 * heuristic, not something the description said, so each lands as a weak draft and
 * never overrides wording that stated the answer outright.
 */
function applyCrossFieldRules(out: Suggestion[], text: string): void {
  const valueOf = (field: PrefillField) => out.find((item) => item.field === field)?.value;

  // A clean room exists so that neither side takes custody of the other's records:
  // data goes in, only an answer comes out.
  const cleanRoom = firstMatch(text, [/\bclean ?room\b/i]);
  if (cleanRoom) softSet(out, "custodyChange", "no", [cleanRoom]);

  // An overlap check returns the people two parties have in common, which can be very
  // few. The description almost never says so, but it is not safe to answer "no".
  const purpose = valueOf("purpose");
  if (purpose === "overlap") {
    const evidence = out.find((item) => item.field === "purpose")?.evidence ?? [];
    softSet(out, "smallResults", "notSure", evidence);
  }

  // Matching records across two organisations is exactly where identifier formats
  // disagree, and one side cannot vouch for the other's.
  const participants = valueOf("participants");
  if (purpose === "overlap" && participants !== undefined && participants !== "internal") {
    const evidence = out.find((item) => item.field === "participants")?.evidence ?? [];
    softSet(out, "identifierConsistency", "notSure", evidence);
  }
}

export function suggestAnswers(source: string): Suggestion[] {
  const text = source.slice(0, MAX_SCAN_LENGTH);
  const out: Suggestion[] = [];

  const dataTypes = suggestDataTypes(text);
  if (dataTypes) out.push(dataTypes);

  const purpose = pickOne(text, PURPOSE_RULES);
  if (purpose) out.push(suggestion("purpose", purpose.value, purpose.strength, [purpose.evidence]));

  const regulations = pickAll(text, REGULATION_RULES);
  if (regulations.values.length > 0) {
    out.push(suggestion("regulations", regulations.values, regulations.strength, regulations.evidence));
  }

  const locations = suggestSubjectLocations(text);
  if (locations) out.push(locations);

  const participants = pickOne(text, PARTICIPANT_RULES);
  if (participants) out.push(suggestion("participants", participants.value, participants.strength, [participants.evidence]));

  const environment = pickOne(text, ENVIRONMENT_RULES);
  if (environment) out.push(suggestion("environmentControl", environment.value, environment.strength, [environment.evidence]));

  const protection = pickOne(text, IDENTIFIER_PROTECTION_RULES);
  if (protection) out.push(suggestion("identifierProtection", protection.value, protection.strength, [protection.evidence]));

  const simple: [PrefillField, Rule<string>[]][] = [
    ["custodyChange", CUSTODY_RULES],
    ["reusableKeys", REUSABLE_KEY_RULES],
    ["retainedArtifacts", RETAINED_RULES],
    ["smallResults", SMALL_RESULT_RULES],
    ["combined", COMBINED_RULES],
    ["secondaryUse", SECONDARY_USE_RULES],
    ["identifierConsistency", CONSISTENCY_RULES],
  ];
  for (const [field, rules] of simple) {
    const hit = pickOne(text, rules);
    if (hit) out.push(suggestion(field, hit.value, hit.strength, [hit.evidence]));
  }

  applyCrossFieldRules(out, text);

  // Silence is reported as "Not sure" where the question allows it, and left blank where
  // it does not. No evidence span, because it was drawn from what the text does not say.
  for (const field of UNSURE_WHEN_UNSTATED) {
    if (!out.some((item) => item.field === field)) {
      out.push(suggestion(field, "notSure", "weak", []));
    }
  }

  return out;
}
