"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AssessmentServiceError, scoringBody, type AssessmentInput, type AssessmentResult, type Recommendation } from "@/lib/assessment";
import {
  answerChange, outcomeFor, planLimit, pointsRemoved, requestSimulation, simulatedPlan, simulationMatches,
  type SimulatedPlan, type Simulation,
} from "@/lib/simulation";
import { RISK_LABELS, RecommendationsView, type SafeguardParts } from "./AssessmentResultView";

type Props = {
  /** The answers that produced `result`. */
  input: AssessmentInput;
  result: AssessmentResult;
  endpoint: string;
  /** Receives what the report should include, or null when there is nothing to simulate. */
  onPlanChange?: (plan: SimulatedPlan | null) => void;
  /** Rendered in the main column after the recommendations. */
  children?: React.ReactNode;
  /** Rendered in the side rail above the what-if score. */
  rail?: React.ReactNode;
};

const COUNT_UP_MS = 600;
const UNAVAILABLE = "The what-if simulator is unavailable right now.";
const RATE_LIMITED = "The what-if simulator is busy. Wait a minute, then try again.";

/** Recommendations with switches that re-score through the backend's what-if outcomes, shown in a side rail. */
export function SafeguardSimulator(props: Props) {
  // New answers or a new result start a fresh simulation with nothing applied.
  return <Simulator key={`${scoringBody(props.input)}|${props.result.assessedAt}`} {...props} />;
}

function Simulator({ input, result, endpoint, onPlanChange, children, rail }: Props) {
  const [simulation, setSimulation] = useState<Simulation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [applied, setApplied] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const controller = new AbortController();
    requestSimulation(input, endpoint, controller.signal)
      .then((value) => { setSimulation(value); setError(null); })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        setError(failure instanceof AssessmentServiceError && failure.status === 429 ? RATE_LIMITED : UNAVAILABLE);
      });
    return () => controller.abort();
  }, [input, endpoint, attempt]);

  const matches = simulation !== null && simulationMatches(simulation, result);
  const usable = matches && simulation.safeguards.length > 0 ? simulation : null;
  const plan = useMemo(() => usable && simulatedPlan(usable, applied, result), [usable, applied, result]);
  useEffect(() => {
    onPlanChange?.(plan);
    return () => onPlanChange?.(null);
  }, [plan, onPlanChange]);
  const safeguards = useMemo(() => new Map(usable?.safeguards.map((item) => [item.recommendationId, item])), [usable]);

  // Biggest risk reduction first; recommendations that change no scored answer keep their priority order.
  const order = useMemo(() => {
    if (!usable) return result.recommendations;
    const rank = new Map(usable.safeguards.map((item, index) => [item.recommendationId, index]));
    const rankOf = (item: Recommendation) => rank.get(item.id) ?? Infinity;
    return result.recommendations.toSorted((a, b) => rankOf(a) - rankOf(b) || a.priority - b.priority);
  }, [usable, result.recommendations]);

  const toggle = (id: string) => setApplied((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const note = (): React.ReactNode => {
    if (error) return (
      <p className="simulator-note" role="alert">
        {error} <button className="secondary" type="button" onClick={() => { setError(null); setAttempt((value) => value + 1); }}>Try again</button>
      </p>
    );
    if (!simulation) return <p className="simulator-note">Preparing the what-if simulator…</p>;
    if (!matches) return <p className="simulator-note">What-if simulation uses the current scoring rules, so it isn’t available for this result.</p>;
    return null;
  };

  const safeguard = (item: Recommendation): SafeguardParts | null => {
    const found = usable && safeguards.get(item.id);
    if (!found) return null;
    const points = pointsRemoved(usable, applied, item.id);
    const change = answerChange(found);
    const on = applied.has(item.id);
    return {
      applied: on,
      toggle: (
        <label className="safeguard-toggle">
          <input type="checkbox" role="switch" checked={on} onChange={() => toggle(item.id)} />
          <span className="sr-only">Apply this safeguard: {item.title}</span>
        </label>
      ),
      points: <>−{points}<span className="sr-only"> points</span></>,
      change: `${change.question} → ${change.answer}`,
    };
  };
  const unavailable = usable ? null : note();

  return (
    <div className="results-layout">
      <div className="results-main">
        <RecommendationsView result={result} order={order} safeguard={usable ? safeguard : undefined} />
        {children}
      </div>
      <aside className="results-rail" aria-label="What-if score">
        {rail && <div className="rail-extra">{rail}</div>}
        {usable ? (
          <SimulatorPanel simulation={usable} applied={applied}
            onApplyPlan={() => setApplied(new Set(usable.plan.applied))} onClear={() => setApplied(new Set())} />
        ) : unavailable && <div className="card simulator">{unavailable}</div>}
      </aside>
    </div>
  );
}

function SimulatorPanel({ simulation, applied, onApplyPlan, onClear }: {
  simulation: Simulation;
  applied: ReadonlySet<string>;
  onApplyPlan: () => void;
  onClear: () => void;
}) {
  const { assessed, plan } = simulation;
  const current = outcomeFor(simulation, applied);
  const shown = useCountUp(current.score);
  const removed = assessed.score - current.score;
  const planApplied = plan.applied.length === applied.size && plan.applied.every((id) => applied.has(id));
  const limit = planLimit(simulation);
  const panel = useRef<HTMLElement>(null);
  useStickyOffset(panel);

  return (
    <section ref={panel} className="card simulator" aria-labelledby="simulator-heading" data-risk={current.level.toLowerCase()}>
      <h3 className="card-title" id="simulator-heading">What-if score</h3>
      <p className="simulator-score">
        <b aria-hidden="true">{shown}</b>
        <span key={current.level} className="risk-label level-change">{RISK_LABELS[current.level]} risk</span>
      </p>
      <p className="simulator-delta">{applied.size ? `Down ${removed} from ${assessed.score}` : "No safeguards on"}</p>
      <div className="simulator-actions">
        {plan.applied.length > 0 && (
          <button className="secondary" type="button" disabled={planApplied} onClick={onApplyPlan}>Apply best plan ({plan.score})</button>
        )}
        <button className="secondary" type="button" disabled={!applied.size} onClick={onClear}>Clear</button>
      </div>
      {limit && <p className="simulator-limit">{limit}</p>}
      <p className="sr-only" role="status">Simulated score {current.score} out of 100, {current.level.toLowerCase()} risk.</p>
    </section>
  );
}

/** Publishes the pinned panel's height, so the page scrolls focused items clear of it (see globals.css). */
function useStickyOffset(panel: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = panel.current;
    if (!element || typeof ResizeObserver !== "function") return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty("--simulator-height", `${element.getBoundingClientRect().height}px`));
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--simulator-height");
    };
  }, [panel]);
}

/** Counts from the last shown value to `target`, or jumps there when motion is reduced. */
function useCountUp(target: number): number {
  const [shown, setShown] = useState(target);
  const last = useRef(target);
  useEffect(() => {
    const from = last.current;
    const instant = from === target || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = instant ? 1 : Math.min(1, (now - started) / COUNT_UP_MS);
      last.current = Math.round(from + (target - from) * (1 - (1 - progress) ** 3));
      setShown(last.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}
