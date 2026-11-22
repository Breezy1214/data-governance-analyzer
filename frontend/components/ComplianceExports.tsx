"use client";

import { useState } from "react";
import type { AssessmentInput, AssessmentResult } from "@/lib/assessment";
import {
  EXPORT_LABELS,
  downloadComplianceExport,
  exportProvenance,
  type ExportFormat,
  type ExportKind,
} from "@/lib/compliance-exports";

/**
 * Compliance-format downloads (SCRUM-36).
 *
 * The standard report says what we found; these say it in the shape a compliance team
 * files. Everything is built in the browser from the assessment already on screen, so
 * choosing a format makes no request and the description never travels with the file.
 */

const FORMATS: { format: ExportFormat; label: string; hint: string }[] = [
  { format: "docx", label: "Word", hint: "to finish and sign" },
  { format: "pdf", label: "PDF", hint: "to file as-is" },
  { format: "json", label: "JSON", hint: "for another system" },
];

export function ComplianceExports({ input, result }: { input: AssessmentInput; result: AssessmentResult }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (kind: ExportKind, format: ExportFormat) => {
    const id = `${kind}-${format}`;
    setBusy(id);
    setError(null);
    try {
      await downloadComplianceExport(kind, format, input, result);
    } catch {
      setError("That export could not be built. Try again, or use another format.");
    } finally {
      setBusy(null);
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
      <p className="method-note">
        Built in this browser; nothing is uploaded. {exportProvenance(result)} Recommendations
        are mapped to NIST Privacy Framework, NIST AI RMF and ISO/IEC 42001 controls as a
        signpost — a mapping is not a claim of conformance.
      </p>
    </div>
  );
}
