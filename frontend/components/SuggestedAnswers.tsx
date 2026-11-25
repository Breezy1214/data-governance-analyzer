"use client";

import {
  CHOICE_QUESTIONS,
  DATA_TYPE_LABELS,
  PURPOSE_LABELS,
  QUESTION_LABELS,
  REGULATION_LABELS,
  SUBJECT_LOCATION_LABELS,
  type ChoiceField,
  type Purpose,
} from "@/lib/assessment";
import type { Evidence, PrefillField, Suggestion } from "@/lib/prefill";

/**
 * Answers drafted from the description (SCRUM-32), offered for confirmation.
 *
 * A draft is only ever a proposal: this component never writes an answer itself, it
 * calls onAccept and the wizard copies the value into the questionnaire. Nothing a
 * person has not accepted can reach the scoring API, because nothing unaccepted is
 * ever in the answers to begin with.
 */

/** Every multi-answer question needs an entry, or its draft renders as raw option codes. */
const MULTI_LABELS: Record<string, Record<string, string>> = {
  dataTypes: DATA_TYPE_LABELS,
  regulations: REGULATION_LABELS,
  subjectLocations: SUBJECT_LOCATION_LABELS,
};

export function questionLabel(field: PrefillField): string {
  if (field in QUESTION_LABELS) return QUESTION_LABELS[field as keyof typeof QUESTION_LABELS];
  return CHOICE_QUESTIONS[field as ChoiceField].legend;
}

export function answerLabel(field: PrefillField, value: string | string[]): string {
  if (Array.isArray(value)) {
    const labels = MULTI_LABELS[field] ?? {};
    return value.map((item) => labels[item] ?? item).join(", ");
  }
  if (field === "purpose") return PURPOSE_LABELS[value as Purpose] ?? value;
  const options: Record<string, string> = CHOICE_QUESTIONS[field as ChoiceField]?.options ?? {};
  return options[value] ?? value;
}

/** The sentence a draft came from, with the matched words marked. */
function EvidenceQuote({ description, evidence }: { description: string; evidence: Evidence[] }) {
  const [span] = evidence;
  if (!span) {
    return <p className="draft-evidence draft-inferred">Not stated — drafted from what the description leaves out.</p>;
  }
  // Widen to the surrounding sentence so the quote reads as language, not a fragment.
  const start = Math.max(0, description.lastIndexOf(".", span.start) + 1);
  const dot = description.indexOf(".", span.end);
  const end = dot === -1 ? description.length : dot + 1;
  const sentence = description.slice(start, end);
  const from = span.start - start;
  const to = span.end - start;
  return (
    <p className="draft-evidence">
      <q>
        {sentence.slice(0, from)}
        <mark>{sentence.slice(from, to)}</mark>
        {sentence.slice(to)}
      </q>
    </p>
  );
}

export function SuggestedAnswers({ description, suggestions, resolved, onAccept, onAcceptAll, onDismiss }: {
  description: string;
  suggestions: Suggestion[];
  /** Fields the person has already accepted or dismissed; those drop off the list. */
  resolved: ReadonlySet<string>;
  onAccept: (suggestion: Suggestion) => void;
  onAcceptAll: (suggestions: Suggestion[]) => void;
  onDismiss: (field: PrefillField) => void;
}) {
  const open = suggestions.filter((item) => !resolved.has(item.field));
  if (open.length === 0) return null;

  const strong = open.filter((item) => item.strength === "strong").length;
  return (
    <div className="card drafts">
      <div className="outcome-head">
        <h3 className="card-title">Drafted from your description</h3>
        <span className="outcome-counts">{open.length} to confirm</span>
      </div>
      <p className="lede">
        Read each one before you accept it. Nothing here is used until you do, and your
        description stays in this browser — it is never uploaded.
        {strong > 0 && ` ${strong} came from wording that states the answer outright.`}
      </p>
      <div className="draft-actions">
        <button type="button" className="secondary" onClick={() => onAcceptAll(open)}>
          Accept all {open.length}
        </button>
      </div>
      <ul className="draft-list">
        {open.map((item) => (
          <li key={item.field}>
            <div className="draft-head">
              <h4>{questionLabel(item.field)}</h4>
              <span className={`draft-strength draft-${item.strength}`}>
                {item.strength === "strong" ? "Stated" : "Inferred"}
              </span>
            </div>
            <p className="draft-answer"><b>{answerLabel(item.field, item.value)}</b></p>
            <EvidenceQuote description={description} evidence={item.evidence} />
            <div className="draft-actions">
              <button type="button" className="primary" onClick={() => onAccept(item)}>
                Use this
              </button>
              <button type="button" className="secondary" onClick={() => onDismiss(item.field)}>
                I&rsquo;ll answer it
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
