import { describe, expect, it } from "vitest";
import { suggestAnswers, type Suggestion } from "../lib/prefill";
import corpus from "./fixtures/prefill-corpus.json";
import scenarios from "./lib-demo-scenarios";

/** Every question the questionnaire asks. subjectLocations arrived with SCRUM-33. */
const FIELDS = [
  "dataTypes", "purpose", "regulations", "subjectLocations", "participants",
  "environmentControl", "identifierProtection", "custodyChange", "reusableKeys",
  "retainedArtifacts", "smallResults", "combined", "secondaryUse", "identifierConsistency",
] as const;

function draftFor(text: string, field: string): Suggestion | undefined {
  return suggestAnswers(text).find((item) => item.field === field);
}

function matches(want: unknown, got: unknown): boolean {
  if (!Array.isArray(want)) return got === want;
  return Array.isArray(got) && want.length === got.length && want.every((v) => got.includes(v));
}

describe("the pre-fill corpus", () => {
  it.each(corpus.cases.map((c) => [`${c.field}=${JSON.stringify(c.value)}: ${c.text}`, c] as const))(
    "%s",
    (_label, testCase) => {
      const draft = draftFor(testCase.text, testCase.field);
      expect(draft, `no suggestion for ${testCase.field}`).toBeDefined();
      expect(matches(testCase.value, draft!.value), `got ${JSON.stringify(draft!.value)}`).toBe(true);
    },
  );

  /**
   * Gaps we know about are asserted as misses on purpose. If a rule change starts
   * getting one right, this fails and the case moves up into `cases`.
   */
  it.each(corpus.known_gaps.map((g) => [`${g.field}: ${g.text.slice(0, 48)}…`, g] as const))(
    "still misses %s",
    (_label, gap) => {
      const draft = draftFor(gap.text, gap.field);
      expect(matches(gap.expected, draft?.value)).toBe(false);
    },
  );
});

describe("drafting a whole scenario", () => {
  it.each(scenarios.map((s) => [s.id, s] as const))("%s drafts at least 10 answers correctly", (_id, scenario) => {
    const drafts = new Map(suggestAnswers(scenario.input.description).map((d) => [d.field, d]));
    const hits = FIELDS.filter((field) => matches(scenario.input[field], drafts.get(field)?.value));
    expect(hits.length).toBeGreaterThanOrEqual(10);
  });

  it("never drafts an answer the questionnaire does not offer", () => {
    for (const scenario of scenarios) {
      for (const draft of suggestAnswers(scenario.input.description)) {
        expect(FIELDS).toContain(draft.field);
        expect(draft.value).not.toBe("");
      }
    }
  });
});

describe("evidence", () => {
  const text = "The vendor would receive readable records and keep copies after the project ends.";

  it("points at the exact words it drew the answer from", () => {
    const draft = draftFor(text, "identifierProtection");
    expect(draft?.value).toBe("cleartext");
    const [span] = draft!.evidence;
    expect(text.slice(span.start, span.end)).toBe(span.text);
    expect(span.text.toLowerCase()).toContain("readable records");
  });

  it("marks an answer inferred from silence as weak, with no span to point at", () => {
    const draft = draftFor("A simple internal count of sign-ups.", "combined");
    expect(draft?.strength).toBe("weak");
    expect(draft?.evidence).toEqual([]);
  });

  it("reports wording that states the answer outright as strong", () => {
    expect(draftFor(text, "retainedArtifacts")?.strength).toBe("strong");
  });
});

describe("precision traps", () => {
  it("does not read a card partner's name as financial data", () => {
    const draft = draftFor("a retailer and its co-branded credit card partner", "dataTypes");
    expect(draft?.value ?? []).not.toContain("financial");
  });

  it("does not read a reused match key as reusing the data itself", () => {
    const text = "the same match key would be reused for future campaigns";
    expect(draftFor(text, "reusableKeys")?.value).toBe("yes");
    expect(draftFor(text, "secondaryUse")?.value).toBe("no");
  });

  it("treats a clean room as no change of custody", () => {
    const draft = draftFor("customer records are sent into a third-party clean room", "custodyChange");
    expect(draft?.value).toBe("no");
    expect(draft?.strength).toBe("weak");
  });

  it("does not guess a jurisdiction that was never mentioned", () => {
    expect(draftFor("a retailer plans a joint loyalty offer", "regulations")).toBeUndefined();
  });

  it("suggests nothing at all for text with no signal", () => {
    expect(suggestAnswers("").every((d) => d.strength === "weak")).toBe(true);
    expect(suggestAnswers("").some((d) => d.evidence.length > 0)).toBe(false);
  });
});
