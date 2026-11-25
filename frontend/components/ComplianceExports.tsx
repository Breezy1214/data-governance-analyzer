"use client";

import { useEffect, useRef, useState } from "react";
import type { AssessmentInput, AssessmentResult } from "@/lib/assessment";
import {
  CONTROL_MAPPING_APPROVAL,
  EXPORT_LABELS,
  downloadComplianceExport,
  exportProvenance,
  type ExportFormat,
  type ExportKind,
} from "@/lib/compliance-exports";
import type { ReviewEvent } from "@/lib/review";

/**
 * Compliance-format downloads (SCRUM-36).
 *
 * The standard report says what we found; these say it in the shape a compliance team
 * files. Everything is built in the browser from the assessment already on screen, so
 * choosing a format makes no request and the description never travels with the file.
 */

const FORMATS: { format: ExportFormat; label: string; hint: string }[] = [
  { format: "docx", label: "Word", hint: "to finish and sign" },
  // Not "to file as-is": the decision, signature and attestation fields are still blank.
  { format: "pdf", label: "PDF", hint: "to review or print" },
  { format: "json", label: "JSON", hint: "for another system" },
];

export function ComplianceExports({ input, result, signOff }: {
  input: AssessmentInput;
  result: AssessmentResult;
  /** The approval recorded in the register, included in the export as an internal record. */
  signOff?: ReviewEvent;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);

  /**
   * A Word or PDF export can take a moment. If the assessment it was built from is cleared
   * or replaced first — start over, a step change, the idle timeout — the file must not
   * still arrive, or a person is handed a document for answers that no longer exist.
   */
  useEffect(() => {
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [input, result]);

  const download = async (kind: ExportKind, format: ExportFormat) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(`${kind}-${format}`);
    setError(null);
    try {
      await downloadComplianceExport(kind, format, input, result, controller.signal, signOff);
    } catch {
      if (!controller.signal.aborted) {
        setError("That export could not be built. Try again, or use another format.");
      }
    } finally {
      // A superseded or cancelled run must not clear a newer run's busy state.
      if (pending.current === controller) {
        pending.current = null;
        if (!controller.signal.aborted) setBusy(null);
      }
    }
  };

  return (
    <div className="card exports">
      <h3 className="card-title">Compliance exports</h3>
      <p className="lede">
        The same assessment in the formats a privacy team files. Each one is a drafted
        record with the sign-off left blank, not a filed assessment.
      </p>

      {(Object.keys(EXPORT_LABELS) as ExportKind[]).map((kind) => (
        <div className="export-row" key={kind}>
          <h4>{EXPORT_LABELS[kind]}</h4>
          <div className="export-formats">
            {FORMATS.map(({ format, label, hint }) => (
              <button
                key={format}
                type="button"
                className="secondary"
                disabled={busy !== null}
                aria-busy={busy === `${kind}-${format}`}
                onClick={() => download(kind, format)}
              >
                {busy === `${kind}-${format}` ? "Building…" : label}
                <span className="export-hint"> {hint}</span>
              </button>
            ))}
          </div>
        </div>
      ))}

      {error && <p className="error" role="alert">{error}</p>}
      {CONTROL_MAPPING_APPROVAL !== "approved" && (
        <p className="limitations">
          <b>Control mappings are pending review.</b> They have not been approved, and the
          notice travels inside every exported file so a reader who only has the document
          still sees it.
        </p>
      )}
      <p className="method-note">
        Built in this browser; nothing is uploaded. {exportProvenance(result)} Recommendations
        are mapped to NIST Privacy Framework, NIST AI RMF and ISO/IEC 42001 controls as a
        signpost — a mapping is not a claim of conformance.
      </p>
    </div>
  );
}
