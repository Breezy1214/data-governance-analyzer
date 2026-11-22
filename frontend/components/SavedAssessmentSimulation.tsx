"use client";

import { useState } from "react";
import type { AssessmentInput, AssessmentResult } from "@/lib/assessment";
import { SIMULATIONS_ENDPOINT, type SimulatedPlan } from "@/lib/simulation";
import { ResultsLayout } from "./AssessmentResultView";
import { SafeguardSimulator } from "./SafeguardSimulator";
import { SavedAssessmentActions, type SavedAssessmentActionsProps } from "./SavedAssessmentActions";

/** A saved result's recommendations with the what-if simulator. Simulating only re-scores; the saved version is untouched. */
export function SavedAssessmentSimulation({ input, result, actions, children, rail }: {
  input: AssessmentInput;
  result: AssessmentResult;
  actions: Omit<SavedAssessmentActionsProps, "input" | "result" | "simulated">;
  /** Rendered in the main column after the recommendations. */
  children: React.ReactNode;
  /** Rendered beside the main column, above the what-if score. */
  rail?: React.ReactNode;
}) {
  const [simulated, setSimulated] = useState<SimulatedPlan | null>(null);
  return <>
    <SafeguardSimulator input={input} result={result} endpoint={SIMULATIONS_ENDPOINT} onPlanChange={setSimulated}>
      {({ list, panel }) => <ResultsLayout extra={rail} panel={panel} main={<>{list}{children}</>} />}
    </SafeguardSimulator>
    <SavedAssessmentActions {...actions} input={input} result={result} simulated={simulated} />
  </>;
}
