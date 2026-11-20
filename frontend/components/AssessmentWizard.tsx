"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import {
  AssessmentInput,
  AssessmentResult,
  AssessmentServiceError,
  CHOICE_FIELDS,
  CHOICE_QUESTIONS,
  ChoiceField,
  DATA_TYPE_LABELS,
  DESCRIPTION_MAX_LENGTH,
  DataType,
  DraftInput,
  EMPTY_INPUT,
  PURPOSE_LABELS,
  QUESTION_COUNT,
  QUESTION_LABELS,
  Purpose,
  REGULATION_LABELS,
  Regulation,
  SavedVersion,
  completeAnswers,
  requestAssessment,
  toggleRegulation,
  validateDescription,
  validateQuestions,
} from "@/lib/assessment";
import { downloadAssessmentReport } from "@/lib/report";
import { assessmentPath } from "@/lib/register";
import {
  ACCEPTED_FILE_TYPES,
  ACCEPTED_LABEL,
  DocumentImportError,
  extractDocumentText,
} from "@/lib/document-import";
import { SuggestedAnswers } from "@/components/SuggestedAnswers";
import { suggestAnswers, type PrefillField, type Suggestion } from "@/lib/prefill";
import { IDLE_TIMEOUT_MS, Step, clearDraft, loadSession, purgeLegacyDrafts, reachableStep, saveDraft } from "@/lib/session";
import { containsSensitiveData, redactSensitiveData } from "@/lib/sensitive-data";
import { bindDraft } from "@/lib/auth-client";
import { Brand, Icon, IconName } from "@/components/Icons";
import { ConfirmPanel } from "@/components/ConfirmPanel";
import { ThemeToggle } from "@/components/ThemeToggle";
import { AssessmentRecord, RISK_BANDS, ScoreBreakdown } from "@/components/AssessmentResultView";
import { SafeguardSimulator } from "@/components/SafeguardSimulator";
import { SIMULATIONS_ENDPOINT, type SimulatedPlan } from "@/lib/simulation";

const STEPS: { label: string; icon: IconName }[] = [
  { label: "Describe", icon: "describe" },
  { label: "Answer questions", icon: "questions" },
  { label: "Assessment", icon: "assessment" },
  { label: "Recommendations", icon: "recommendations" },
];
const IDLE_MINUTES = IDLE_TIMEOUT_MS / 60_000;
const ASSESSMENT_ERRORS: Record<number, string> = {
  422: "The assessment service could not accept these answers. Review them and try again.",
  429: "Too many assessments were requested in the last minute. Wait a minute, then try again.",
};
const ASSESSMENT_UNAVAILABLE = "The assessment service is unavailable. Your answers are still in this tab—please try again.";
const DRAFT_SAVE_DELAY_MS = 400;

/** A checkbox, or a radio when given a group name. The native input supplies the keyboard and screen-reader behaviour. */
function Choice({ name, selected, children, onClick }: {
  name?: string;
  selected: boolean;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <label className="choice">
      <input className="choice-input" type={name ? "radio" : "checkbox"} name={name} checked={selected} onChange={onClick} />
      <span aria-hidden="true" className="choice-mark" />
      {children}
    </label>
  );
}

function ChoiceQuestion({ field, value, onChange }: {
  field: ChoiceField;
  value: string;
  onChange: (value: string) => void;
}) {
  const { legend, detail, options } = CHOICE_QUESTIONS[field];
  const entries = Object.entries(options);
  return (
    <fieldset className="question-block">
      <legend>{legend}</legend>
      <p>{detail}</p>
      <div className={entries.length > 3 ? "choice-grid" : "binary-row"}>
        {entries.map(([key, label]) => (
          <Choice key={key} name={field} selected={value === key} onClick={() => onChange(key)}>{label}</Choice>
        ))}
      </div>
    </fieldset>
  );
}

const QUESTION_GROUPS: { title: string; fields: ChoiceField[] }[] = [
  { title: "Who is involved", fields: ["participants", "environmentControl"] },
  { title: "How identifiers are handled", fields: ["identifierProtection", "custodyChange", "reusableKeys", "retainedArtifacts"] },
  { title: "What the results could reveal", fields: ["smallResults", "combined", "secondaryUse"] },
];

export type Stat = { title: string; badge: string; value: string | number; unit?: string; detail: React.ReactNode };

function StatCard({ title, badge, value, unit, detail }: Stat) {
  return (
    <div className="stat-card">
      <div className="stat-head"><span>{title}</span><span className="badge">{badge}</span></div>
      <p className="stat-value">{value}{unit && <small>{unit}</small>}</p>
      <p className="stat-detail">{detail}</p>
    </div>
  );
}

const INTRO_STATS: Stat[] = [
  { title: "Questions", badge: "Step 2", value: QUESTION_COUNT, detail: <>About data, <b>access</b> and use</> },
  { title: "Risk score", badge: "Step 3", value: "0–100", detail: <>Across <b>{RISK_BANDS.length}</b> risk bands</> },
];

const PRIVACY_STATS: Stat[] = [
  { title: "Draft retention", badge: "This tab", value: IDLE_MINUTES, unit: "min", detail: <>Cleared when <b>idle</b></> },
  { title: "Description saved", badge: "Never", value: 0, unit: "chars", detail: <>Only answers and results go to <b>My assessments</b></> },
];

function statsFor(step: number, input: DraftInput, result: AssessmentResult | null, privacyStats: Stat[]): Stat[] {
  if (step === 0) return [...INTRO_STATS, ...privacyStats];
  if (step === 1) {
    const answers = CHOICE_FIELDS.map((field) => input[field]);
    const answered = (input.purpose ? 1 : 0) + (input.dataTypes.length > 0 ? 1 : 0) + (input.regulations.length > 0 ? 1 : 0) + answers.filter(Boolean).length;
    const complete = validateQuestions(input) === null;
    const unknowns = answers.filter((answer) => answer === "notSure").length + (input.regulations.includes("notSure") ? 1 : 0);
    return [
      {
        title: "Questions answered",
        badge: complete ? "Complete" : "In progress",
        value: answered,
        unit: `/ ${QUESTION_COUNT}`,
        detail: complete ? <>Ready to <b>assess</b></> : <>All required <b>before scoring</b></>,
      },
      { title: "Data types", badge: "Question 1", value: input.dataTypes.length, unit: `/ ${Object.keys(DATA_TYPE_LABELS).length}`, detail: <>Types <b>selected</b> so far</> },
      { title: "Not sure", badge: "So far", value: unknowns, detail: <>Counted as the <b>riskier</b> answer</> },
    ];
  }
  // The recommendations step carries its own summary.
  if (!result || step === 3) return [];
  return [
    { title: "Recommendations", badge: "Next step", value: result.recommendations.length, detail: <>Tailored to <b>your answers</b></> },
    { title: "Risk factors", badge: "Found", value: result.factors.length, detail: <>Driving <b>this score</b></> },
    { title: "Specialist review", badge: "Flagged", value: result.limitations.length, detail: <>Areas needing <b>expert sign-off</b></> },
  ];
}

/** Fills every answer, then opens the questions so they can be reviewed before scoring. */
export type Prefill = (input: AssessmentInput, label: string) => void;

export function AssessmentWizard({
  account, draftOwner, onUnauthorized, endpointFor, simulationEndpoint = SIMULATIONS_ENDPOINT, keepDrafts = true,
  privacyStats = PRIVACY_STATS, intro: Intro, initialInput = EMPTY_INPUT, notice,
}: {
  account?: React.ReactNode;
  draftOwner?: string;
  onUnauthorized?: () => void;
  /** Where answers are scored, given the assessment this session last saved to; defaults to the signed-in endpoint. */
  endpointFor?: (savedTo: string | undefined) => string;
  /** Where the what-if simulator re-scores answers. It never saves anything. */
  simulationEndpoint?: string;
  /** When false, nothing is read from or written to this tab's draft storage. */
  keepDrafts?: boolean;
  privacyStats?: Stat[];
  /** Rendered above the description, with a way to prefill the assessment. */
  intro?: React.ComponentType<{ prefill: Prefill }>;
  /** Answers to start from, such as a saved assessment being re-assessed or duplicated. */
  initialInput?: DraftInput;
  notice?: React.ReactNode;
} = {}) {
  const [step, setStep] = useState<Step>(0);
  const [sample, setSample] = useState<string | null>(null);
  const [maxReached, setMaxReached] = useState(0);
  const [input, setInput] = useState<DraftInput>(initialInput);
  const [result, setResult] = useState<AssessmentResult | null>(null);
  // Undefined when this endpoint never saves, null when saving failed.
  const [saved, setSaved] = useState<SavedVersion | null>();
  const [savedTo, setSavedTo] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [simulated, setSimulated] = useState<SimulatedPlan | null>(null);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<{ kind: "notice" | "error"; message: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  // Drafts from the description (SCRUM-32). Held apart from `input` on purpose: a draft
  // only becomes an answer when the person accepts it, so an unconfirmed one cannot be
  // scored. `resolvedDrafts` holds the fields they have accepted or waved away.
  const [drafts, setDrafts] = useState<Suggestion[]>([]);
  const [resolvedDrafts, setResolvedDrafts] = useState<ReadonlySet<string>>(new Set());
  const startOverButton = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const mainHeading = useRef<HTMLHeadingElement>(null);
  const pendingAssessment = useRef<AbortController | null>(null);
  const pendingReport = useRef<AbortController | null>(null);
  const pendingImport = useRef<AbortController | null>(null);
  const [draftReady, setDraftReady] = useState(false);

  const cancelPendingWork = useCallback(() => {
    pendingAssessment.current?.abort();
    pendingAssessment.current = null;
    pendingReport.current?.abort();
    pendingReport.current = null;
    pendingImport.current?.abort();
    pendingImport.current = null;
    setLoading(false);
    setDownloading(false);
    setImporting(false);
  }, []);

  useEffect(() => cancelPendingWork, [cancelPendingWork]);

  const reset = useCallback(() => {
    cancelPendingWork();
    setInput(initialInput);
    setResult(null);
    setSaved(undefined);
    setSavedTo(undefined);
    setSample(null);
    setStep(0);
    setMaxReached(0);
    setError(null);
    setReportError(null);
    setImportStatus(null);
    setConfirmingReset(false);
    setDrafts([]);
    setResolvedDrafts(new Set());
    if (keepDrafts) clearDraft();
  }, [cancelPendingWork, keepDrafts, initialInput]);

  useEffect(() => {
    if (!keepDrafts) return;
    purgeLegacyDrafts();
    if (draftOwner) bindDraft(draftOwner);
    const restored = loadSession();
    // Deferred: sessionStorage is client-only, and react-hooks/set-state-in-effect bans sync setState here.
    const restoreDraft = window.setTimeout(() => {
      if (restored) {
        // A refresh returns to the same screen, including results.
        setInput(restored.input);
        setResult(restored.result);
        setSaved(restored.saved);
        setSavedTo(restored.savedTo);
        setStep(restored.step);
        setMaxReached(restored.result ? 3 : restored.step);
      }
      setDraftReady(true);
    }, 0);
    return () => window.clearTimeout(restoreDraft);
  }, [draftOwner, keepDrafts]);

  // Saving redacts the description, so it waits for a pause in typing instead of running on every key.
  // A layout effect, so the pagehide flush always holds the state already on screen (a passive effect can lag the commit).
  useLayoutEffect(() => {
    if (!draftReady || !keepDrafts) return;
    if (input === EMPTY_INPUT && !result) {
      clearDraft();
      return;
    }
    const save = () => saveDraft({ input, step, result, saved, savedTo });
    const pending = window.setTimeout(save, DRAFT_SAVE_DELAY_MS);
    window.addEventListener("pagehide", save);
    return () => {
      window.clearTimeout(pending);
      window.removeEventListener("pagehide", save);
    };
  }, [input, result, step, saved, savedTo, draftReady, keepDrafts]);

  // Clear the draft after a period of inactivity, even if the tab stays open.
  useEffect(() => {
    let idle: number;
    const restart = () => {
      window.clearTimeout(idle);
      idle = window.setTimeout(() => {
        reset();
        setError(`Your session expired after ${IDLE_MINUTES} minutes of inactivity, so your answers were cleared.`);
      }, IDLE_TIMEOUT_MS);
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((name) => window.addEventListener(name, restart, { passive: true }));
    restart();
    return () => {
      window.clearTimeout(idle);
      events.forEach((name) => window.removeEventListener(name, restart));
    };
  }, [reset]);

  useEffect(() => {
    mainHeading.current?.focus();
  }, [step]);

  const update = <K extends keyof DraftInput>(key: K, value: DraftInput[K]) => {
    cancelPendingWork();
    setInput((current) => ({ ...current, [key]: value }));
    if (result) {
      setResult(null);
      setMaxReached((current) => Math.min(current, 1));
    }
    setSaved(undefined);
    setError(null);
    setReportError(null);
  };

  // `scored` lets assess move on with a result that isn't in state yet.
  const moveTo = (nextStep: Step, scored = result) => {
    cancelPendingWork();
    setConfirmingReset(false);
    // Results are only reached through assess, so the description is the gate a person can hit here.
    if (reachableStep(nextStep, input, scored) < nextStep) {
      setError(validateDescription(input.description));
      return;
    }
    setError(null);
    // Draft on the way into the questions, so the text is read once rather than on
    // every keystroke. A sample scenario arrives already answered and needs no drafting.
    if (nextStep === 1 && step === 0 && !sample) {
      setDrafts(suggestAnswers(input.description));
      setResolvedDrafts(new Set());
    }
    setStep(nextStep);
    setMaxReached((current) => Math.max(current, nextStep));
  };

  const acceptDraft = (item: Suggestion) => {
    update(item.field as keyof DraftInput, item.value as DraftInput[keyof DraftInput]);
    setResolvedDrafts((current) => new Set(current).add(item.field));
  };

  const acceptDrafts = (items: Suggestion[]) => {
    cancelPendingWork();
    setInput((current) => {
      const next = { ...current };
      for (const item of items) Object.assign(next, { [item.field]: item.value });
      return next;
    });
    setResolvedDrafts((current) => {
      const next = new Set(current);
      for (const item of items) next.add(item.field);
      return next;
    });
  };

  const dismissDraft = (field: PrefillField) => {
    setResolvedDrafts((current) => new Set(current).add(field));
  };

  const prefill: Prefill = (answers, label) => {
    reset();
    setInput(answers);
    setSample(label);
    setStep(1);
    setMaxReached(1);
  };

  const assess = async () => {
    if (pendingAssessment.current) return;
    const answers = completeAnswers(input);
    if (!answers) { setError(validateQuestions(input)); return; }
    const controller = new AbortController();
    pendingAssessment.current = controller;
    setLoading(true);
    setError(null);
    try {
      const outcome = await requestAssessment(answers, controller.signal, endpointFor?.(savedTo));
      if (controller.signal.aborted || pendingAssessment.current !== controller) return;
      setResult(outcome.result);
      setSaved(outcome.saved);
      if (outcome.saved) setSavedTo(outcome.saved.assessmentId);
      moveTo(2, outcome.result);
    } catch (failure) {
      if (controller.signal.aborted || pendingAssessment.current !== controller) return;
      if (failure instanceof AssessmentServiceError && failure.status === 401) {
        reset();
        onUnauthorized?.();
        return;
      }
      const status = failure instanceof AssessmentServiceError ? failure.status : 0;
      setError(ASSESSMENT_ERRORS[status] ?? ASSESSMENT_UNAVAILABLE);
    } finally {
      if (pendingAssessment.current === controller) {
        pendingAssessment.current = null;
        setLoading(false);
      }
    }
  };

  const download = async () => {
    const answers = completeAnswers(input);
    if (!result || !answers || pendingReport.current) return;
    const controller = new AbortController();
    pendingReport.current = controller;
    setDownloading(true);
    setReportError(null);
    try {
      await downloadAssessmentReport(answers, result, simulated, controller.signal);
    } catch {
      if (controller.signal.aborted || pendingReport.current !== controller) return;
      setReportError("The report could not be generated. Your assessment is still here—please try again.");
    } finally {
      if (pendingReport.current === controller) {
        pendingReport.current = null;
        setDownloading(false);
      }
    }
  };

  const importDocument = async (file: File | undefined) => {
    if (!file || pendingImport.current) return;
    // Parsing cannot be interrupted, so a reset or idle timeout discards the result instead.
    const controller = new AbortController();
    pendingImport.current = controller;
    setImporting(true);
    setImportStatus(null);
    try {
      const imported = await extractDocumentText(file);
      if (controller.signal.aborted) return;
      update("description", imported.text);
      const summary = imported.truncated
        ? `Imported ${imported.fileName} (first ${DESCRIPTION_MAX_LENGTH.toLocaleString("en-US")} characters).`
        : `Imported ${imported.fileName}.`;
      setImportStatus({
        kind: "notice",
        message: imported.redacted
          ? `${summary} Personal or confidential details were replaced with placeholders such as [name]. Check that it still reads clearly.`
          : summary,
      });
    } catch (failure) {
      if (controller.signal.aborted) return;
      setImportStatus({
        kind: "error",
        message: failure instanceof DocumentImportError
          ? failure.message
          : "That file could not be read. Try another, or type the description instead.",
      });
    } finally {
      if (pendingImport.current === controller) {
        pendingImport.current = null;
        setImporting(false);
      }
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  // Typing clears the error, so this scans once per blocked Continue rather than on every render.
  const offerRedaction = useMemo(
    () => step === 0 && error !== null && containsSensitiveData(input.description),
    [step, error, input.description],
  );
  const saveStatus = saved === null
    ? <div className="error" role="alert"><span>This result couldn’t be saved to My assessments. Your answers are still here.</span>
        <button className="secondary" type="button" disabled={loading} aria-busy={loading} onClick={assess}>{loading ? "Saving…" : "Try saving again"}</button></div>
    : saved && <p className="save-note" role="status">
        Saved to <Link href={assessmentPath(saved.assessmentId, saved.version)}>My assessments</Link> as version {saved.version}.
      </p>;
  // A result only exists while the answers it scored are unchanged, so these are always complete then.
  const scoredAnswers = result && completeAnswers(input);
  const cancelReset = () => {
    flushSync(() => setConfirmingReset(false));
    startOverButton.current?.focus();
  };
  const progress = ((step + 1) / STEPS.length) * 100;
  const stats = statsFor(step, input, result, privacyStats);
  const renderChoice = (field: ChoiceField) => (
    <ChoiceQuestion
      key={field}
      field={field}
      value={input[field]}
      onChange={(value) => update(field, value as DraftInput[ChoiceField])}
    />
  );

  return (
    <div className="app">
      <a className="skip-link" href="#assessment">Skip to the assessment</a>

      <aside className="sidebar" aria-label="Assessment progress">
        <Brand href="#top" />
        <p className="nav-label">Steps</p>
        <ol className="step-list">
          {STEPS.map(({ label, icon }, index) => (
            <li key={label} className={index === step ? "current" : index < step ? "complete" : ""}>
              <button
                type="button"
                onClick={() => index <= maxReached && moveTo(index as Step)}
                disabled={index > maxReached}
                aria-current={index === step ? "step" : undefined}
              >
                <Icon name={icon} />
                <span className="step-name">{label}</span>
                <span className="step-number">0{index + 1}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="progress-card">
          <div className="progress-copy">
            <span>Step {step + 1} of {STEPS.length}</span>
            <b>{Math.round(progress)}%</b>
          </div>
          <div className="progress-track" aria-hidden="true"><i style={{ width: `${progress}%` }} /></div>
        </div>
      </aside>

      <main className="main-area" id="top">
        <div className="topbar">
          <Icon name="grid" size={18} />
          <b>{STEPS[step].label}</b>
          <ThemeToggle />
          {account}
        </div>

        <header className="page-header">
          <div>
            <h1>Readiness Assessment</h1>
            <p>Describe a data initiative in plain language. We’ll surface governance concerns and the controls needed to proceed.</p>
          </div>
          {result && (
            <div className="header-chips">
              <span className="chip">Rubric v{result.rulesVersion} · {result.mappingApprovalStatus === "approved" ? "approved" : "approval pending"}</span>
              {step === 3 && (
                <button className="secondary" type="button" disabled={downloading} aria-busy={downloading} onClick={download}>
                  {downloading ? "Preparing report…" : "Download report (PDF)"}
                </button>
              )}
            </div>
          )}
        </header>

        <section className="workspace" id="assessment">
          <p className="sr-only" role="status">
            {loading ? "Assessing your answers." : `Step ${step + 1} of ${STEPS.length}: ${STEPS[step].label}`}
          </p>
          {stats.length > 0 && (
            <aside className="stat-rail" aria-label="Summary">
              {stats.map((stat) => <StatCard key={stat.title} {...stat} />)}
            </aside>
          )}

          {step === 0 && (
            <div className="step-panel">
              <h2 ref={mainHeading} tabIndex={-1}>What are you proposing?</h2>
              <p className="lede">Include what data is involved, who needs it, and the outcome you want.</p>
              {notice && <p className="sample-note">{notice}</p>}
              {Intro && <Intro prefill={prefill} />}
              <div className="card">
                <label className="text-field" htmlFor="description">
                  <span>Use-case description <b className="badge">Required</b></span>
                  <textarea
                    id="description"
                    value={input.description}
                    onChange={(event) => update("description", event.target.value)}
                    maxLength={DESCRIPTION_MAX_LENGTH}
                    aria-describedby="description-help description-error"
                    aria-invalid={Boolean(error)}
                    placeholder="For example: We want to compare our customer database with a partner’s records to understand which customers we share."
                  />
                </label>
                <div className="field-meta" id="description-help"><span>Describe the kinds of data, not actual records. Names, contact details, birth dates, ID numbers, and passwords are not accepted.</span><span>{input.description.length} / {DESCRIPTION_MAX_LENGTH.toLocaleString("en-US")}</span></div>
                {error && <p className="error" id="description-error" role="alert">{error}</p>}
                {offerRedaction && (
                  <div className="actions">
                    <button className="secondary" type="button" onClick={() => update("description", redactSensitiveData(input.description))}>
                      Replace them with placeholders
                    </button>
                  </div>
                )}

                <div
                  className={dragging ? "dropzone dragging" : "dropzone"}
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    void importDocument(event.dataTransfer.files[0]);
                  }}
                >
                  <span className="dropzone-icon"><Icon name="upload" /></span>
                  <div>
                    <p className="dropzone-title">Drop a document here</p>
                    <p className="dropzone-help" id="upload-help">
                      {ACCEPTED_LABEL}. It stays on your device.
                    </p>
                  </div>
                  <label className="sr-only" htmlFor="document-upload">
                    Import a document ({ACCEPTED_LABEL})
                  </label>
                  <button
                    className="secondary"
                    type="button"
                    disabled={importing}
                    aria-busy={importing}
                    onClick={() => fileInput.current?.click()}
                  >
                    {importing ? "Reading…" : "Choose file"}
                  </button>
                  <input
                    ref={fileInput}
                    id="document-upload"
                    type="file"
                    className="sr-only"
                    accept={ACCEPTED_FILE_TYPES}
                    aria-describedby="upload-help"
                    onChange={(event) => void importDocument(event.target.files?.[0])}
                  />
                </div>
                <p className="method-note import-status" aria-live="polite">{importing ? "Reading your document…" : importStatus?.kind === "notice" && input.description ? importStatus.message : ""}</p>
                {importStatus?.kind === "error" && <p className="error" role="alert">{importStatus.message}</p>}
              </div>
              <div className="actions end"><button className="primary" type="button" onClick={() => moveTo(1)}>Continue <span>→</span></button></div>
            </div>
          )}

          {step === 1 && (
            <div className="step-panel">
              <h2 ref={mainHeading} tabIndex={-1}>How will the data be handled?</h2>
              <p className="lede">Answer based on the planned operating model—not the best-case outcome.</p>
              {sample && <p className="sample-note">Started from the sample “{sample}”. Change any answer, then select Assess risk.</p>}

              <SuggestedAnswers
                description={input.description}
                suggestions={drafts}
                resolved={resolvedDrafts}
                onAccept={acceptDraft}
                onAcceptAll={acceptDrafts}
                onDismiss={dismissDraft}
              />

              <div className="card">
                <h3 className="card-title">The data</h3>
                <fieldset className="question-block">
                  <legend>{QUESTION_LABELS.dataTypes}</legend>
                  <p>Select every type that applies.</p>
                  <div className="choice-grid">
                    {(Object.entries(DATA_TYPE_LABELS) as [DataType, string][]).map(([key, label]) => (
                      <Choice key={key} selected={input.dataTypes.includes(key)} onClick={() => update("dataTypes", input.dataTypes.includes(key) ? input.dataTypes.filter((item) => item !== key) : [...input.dataTypes, key])}>{label}</Choice>
                    ))}
                  </div>
                </fieldset>

                <label className="select-field" htmlFor="purpose">
                  <span>{QUESTION_LABELS.purpose} <b className="badge">Required</b></span>
                  <select id="purpose" required value={input.purpose} onChange={(event) => update("purpose", event.target.value as Purpose)}>
                    <option value="" disabled>Choose an intended use</option>
                    {(Object.entries(PURPOSE_LABELS) as [Purpose, string][]).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              </div>

              {QUESTION_GROUPS.map(({ title, fields }) => (
                <div className="card" key={title}>
                  <h3 className="card-title">{title}</h3>
                  {fields.map(renderChoice)}
                </div>
              ))}

              <div className="card">
                <h3 className="card-title">Rules and readiness</h3>
                <fieldset className="question-block">
                  <legend>{QUESTION_LABELS.regulations}</legend>
                  <p>Select every one that may apply. This adds specialist-review notes and does not change the score.</p>
                  <div className="choice-grid">
                    {(Object.entries(REGULATION_LABELS) as [Regulation, string][]).map(([key, label]) => (
                      <Choice key={key} selected={input.regulations.includes(key)} onClick={() => update("regulations", toggleRegulation(input.regulations, key))}>{label}</Choice>
                    ))}
                  </div>
                </fieldset>
                {renderChoice("identifierConsistency")}
              </div>
              {error && <p className="error" role="alert">{error}</p>}
              <div className="actions"><button className="secondary" type="button" onClick={() => moveTo(0)}>← Back</button><button className="primary" type="button" disabled={loading} aria-busy={loading} onClick={assess}>{loading ? "Assessing…" : "Assess risk"} <span>→</span></button></div>
            </div>
          )}

          {step === 2 && result && (
            <div className="step-panel risk-result" data-risk={result.level.toLowerCase()}>
              <h2 ref={mainHeading} tabIndex={-1}>The proposed use case is <em><span className="risk-icon" aria-hidden="true" />{result.level.toLowerCase()} risk.</em></h2>
              {saveStatus}
              <ScoreBreakdown result={result} />
              <div className="actions"><button className="secondary" type="button" onClick={() => moveTo(1)}>← Back</button><button className="primary" type="button" onClick={() => moveTo(3)}>See recommendations <span>→</span></button></div>
            </div>
          )}

          {step === 3 && result && (
            <div
              className="step-panel"
              data-risk={result.level.toLowerCase()}
            >
              <h2 ref={mainHeading} tabIndex={-1}>Controls before approval.</h2>
              <p className="lede">Use this record to begin privacy, security, and business-owner review.</p>
              {scoredAnswers && <SafeguardSimulator input={scoredAnswers} result={result} endpoint={simulationEndpoint} onPlanChange={setSimulated} />}

              {scoredAnswers && <AssessmentRecord input={scoredAnswers} result={result} />}
              {saveStatus}
              {reportError && <p className="error" role="alert">{reportError}</p>}
              {confirmingReset && (
                <ConfirmPanel
                  id="confirm-reset"
                  title="Start over?"
                  cancelLabel="Keep my assessment"
                  confirmLabel="Yes, start over"
                  onCancel={cancelReset}
                  onConfirm={reset}
                >
                  This clears your answers and this assessment. Download the report first if you need a record.
                </ConfirmPanel>
              )}
              <div className="actions wrap"><button className="secondary" type="button" onClick={() => moveTo(2)}>← Back</button><div><button ref={startOverButton} className="destructive" type="button" aria-expanded={confirmingReset} aria-controls={confirmingReset ? "confirm-reset" : undefined} onClick={() => setConfirmingReset(true)}>Start over</button><button className="primary" type="button" disabled={downloading} aria-busy={downloading} onClick={download}>{downloading ? "Preparing report…" : "Download report (PDF) ↓"}</button></div></div>
            </div>
          )}
        </section>
        <footer>Decision support, not legal advice.</footer>
      </main>
    </div>
  );
}
