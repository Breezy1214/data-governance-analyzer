"use client";

import { answerLabel, questionLabel } from "@/lib/assessment";
import { sentenceAround, type Evidence, type PrefillField, type Suggestion } from "@/lib/prefill";

function EvidenceQuote({ description, evidence }: { description: string; evidence: Evidence[] }) {
  const [span] = evidence;
  if (!span) {
    return <p className="draft-evidence draft-inferred">Not stated — drafted from what the description leaves out.</p>;
  }
  // Widen to the surrounding sentence so the quote reads as language, not a fragment.
  const { start, end } = sentenceAround(description, span.start, span.end);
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

/**
 * Never writes an answer itself: it calls onAccept and the wizard copies the value in.
 * Nothing unaccepted is ever in the answers, so it cannot reach the scoring API.
 */
export function SuggestedAnswers({ description, suggestions, resolved, onAccept, onAcceptAll, onDismiss }: {
  description: string;
  suggestions: Suggestion[];
  /** Fields the person has already accepted or dismissed; those drop off the list. */
  resolved: ReadonlySet<PrefillField>;
  onAccept: (suggestion: Suggestion) => void;
  onAcceptAll: (suggestions: Suggestion[]) => void;
  onDismiss: (field: PrefillField) => void;
}) {
  const open = suggestions.filter((item) => !resolved.has(item.field));
  if (open.length === 0) return null;

  return (
    <div className="card drafts">
      <h3 className="card-title">Drafted from your description</h3>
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
