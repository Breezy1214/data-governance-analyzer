"use client";

import { useEffect, useRef, useState } from "react";
import type { AssessmentInput, AssessmentResult } from "@/lib/assessment";
import {
  CONTROL_MAPPING_APPROVAL,
  EXPORTS,
  downloadComplianceExport,
  exportProvenance,
  type ExportFormat,
  type ExportKind,
} from "@/lib/compliance-exports";
import type { ReviewEvent } from "@/lib/review";

const FORMATS: { format: ExportFormat; label: string; hint: string }[] = [
  { format: "docx", label: "Word", hint: "to finish and sign" },
  // Not "to file as-is": the decision, signature and attestation fields are still blank.
  { format: "pdf", label: "PDF", hint: "to review or print" },
  { format: "json", label: "JSON", hint: "for another system" },
];

export function ComplianceExports({ input, result, signOff }: {
  input: AssessmentInput;
  result: AssessmentResult;
  signOff?: ReviewEvent;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);

  // A file for answers that were cleared or replaced must never arrive.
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
      await downloadComplianceExport(kind, format, { input, result, signOff }, controller.signal);
    } catch {
      if (!controller.signal.aborted) {
        setError("That export could not be built. Try again, or use another format.");
      }
    } finally {
      // A cancelled run still frees the buttons; only a newer run may keep them busy.
      if (pending.current === controller) pending.current = null;
      if (pending.current === null) setBusy(null);
    }
  };

  return (
    <div className="card exports">
      <h3 className="card-title">Compliance exports</h3>
      <p className="lede">
        The same assessment in the formats a privacy team files. Each one is a drafted
        record with the sign-off left blank, not a filed assessment.
      </p>

      {(Object.entries(EXPORTS) as [ExportKind, (typeof EXPORTS)[ExportKind]][]).map(([kind, { label: title }]) => (
        <div className="export-row" key={kind}>
          <h4>{title}</h4>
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
