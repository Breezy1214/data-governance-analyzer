"use client";

import { useEffect, useRef, useState } from "react";
import type { AssessmentInput, AssessmentResult } from "@/lib/assessment";
import {
  CONTROL_MAPPING_APPROVAL,
  EXPORTS,
  downloadComplianceExport,
  type ExportFormat,
  type ExportKind,
} from "@/lib/compliance-exports";
import type { ReviewEvent } from "@/lib/review";

const FORMATS: { format: ExportFormat; label: string }[] = [
  { format: "docx", label: "Word" },
  { format: "pdf", label: "PDF" },
  { format: "json", label: "JSON" },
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

      {(Object.entries(EXPORTS) as [ExportKind, (typeof EXPORTS)[ExportKind]][]).map(([kind, { label: title }]) => (
        <div className="export-row" key={kind}>
          <h4>{title}</h4>
          <div className="export-formats">
            {FORMATS.map(({ format, label }) => (
              <button
                key={format}
                type="button"
                className="secondary"
                disabled={busy !== null}
                aria-busy={busy === `${kind}-${format}`}
                onClick={() => download(kind, format)}
              >
                {busy === `${kind}-${format}` ? "Building…" : label}
              </button>
            ))}
          </div>
        </div>
      ))}

      {error && <p className="error" role="alert">{error}</p>}
      {CONTROL_MAPPING_APPROVAL !== "approved" && (
        <p className="limitations">Control mappings are pending review.</p>
      )}
    </div>
  );
}
