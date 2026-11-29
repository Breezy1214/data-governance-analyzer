import { describe, expect, it } from "vitest";
import { suggestAnswers, type Suggestion } from "../lib/prefill";
import corpus from "./fixtures/prefill-corpus.json";
import { DEMO_SCENARIOS as scenarios } from "../lib/demo-scenarios";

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

/**
 * Coverage is now lower than it was, and deliberately so. An earlier version answered
 * "no" to retention, reuse, combination and small results whenever the description said
 * nothing, which scored well against these scenarios because their intended answers are
 * mostly "no" — but it was guessing, and Accept all copied the guesses into the scored
 * answers. What is asserted here instead is the property that matters: a draft offered
 * as "stated" is never wrong.
 */
describe("drafting a whole scenario", () => {
  const drafted = (scenario: (typeof scenarios)[number]) =>
    new Map(suggestAnswers(scenario.input.description).map((d) => [d.field, d]));

  /** Omitting an answer is incompleteness; contradicting one is an error. Only the second fails. */
  const contradicts = (want: unknown, got: unknown) => {
    if (got === undefined) return false;
    if (Array.isArray(want)) return !Array.isArray(got) || !got.every((v) => want.includes(v));
    return got !== want;
  };

  it.each(scenarios.map((s) => [s.id, s] as const))(
    "%s never states an answer that contradicts the intended one",
    (_id, scenario) => {
      const drafts = drafted(scenario);
      const wrong = FIELDS.filter((field) => {
        const draft = drafts.get(field);
        return draft?.strength === "strong" && contradicts(scenario.input[field], draft.value);
      });
      expect(wrong).toEqual([]);
    },
  );

  it.each(scenarios.map((s) => [s.id, s] as const))("%s drafts the answers it can read", (_id, scenario) => {
    const drafts = drafted(scenario);
    const right = FIELDS.filter((field) => matches(scenario.input[field], drafts.get(field)?.value));
    // Lower than the ticket's "10 of 13", which that earlier guessing met. See the note above.
    expect(right.length).toBeGreaterThanOrEqual(7);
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

  it("reports silence as Not sure, weak and with no span to point at", () => {
    const draft = draftFor("A simple internal count of sign-ups.", "retainedArtifacts");
    expect(draft?.value).toBe("notSure");
    expect(draft?.strength).toBe("weak");
    expect(draft?.evidence).toEqual([]);
  });

  /** combined and secondaryUse offer only yes and no, so silence leaves them blank. */
  it("leaves a yes/no question unanswered rather than assuming the safe answer", () => {
    for (const field of ["combined", "secondaryUse"]) {
      expect(draftFor("A simple internal count of sign-ups.", field)).toBeUndefined();
    }
  });

  it("reports wording that states the answer outright as strong", () => {
    expect(draftFor(text, "retainedArtifacts")?.strength).toBe("strong");
  });
});

/** Each of these once drafted a confidently wrong answer. */
describe("wording that reverses the meaning", () => {
  it("does not read 'nothing is retained' as retention", () => {
    expect(draftFor("Nothing is retained after the project.", "retainedArtifacts")?.value).toBe("no");
  });

  it("does not read 'we do not train an AI model' as AI training", () => {
    expect(draftFor("We do not train an AI model.", "purpose")).toBeUndefined();
  });

  it("does not read 'we will not combine it' as combination", () => {
    expect(draftFor("We will not combine it with other datasets.", "combined")).toBeUndefined();
  });

  /** A negation governs its own clause only, or every later statement would be inverted. */
  it("lets a later clause state the opposite of an earlier negation", () => {
    const draft = draftFor("We do not use a vendor, and we will retain copies.", "retainedArtifacts");
    expect(draft?.value).toBe("yes");
    expect(draft?.strength).toBe("strong");
  });

  it("reads a later positive statement after a negated one", () => {
    const text = "We do not keep copies of the raw file. The vendor keeps copies after the project ends.";
    expect(draftFor(text, "retainedArtifacts")?.value).toBe("yes");
  });

  it("still reads plain positive wording", () => {
    expect(draftFor("The vendor keeps copies after the project ends.", "retainedArtifacts")?.value).toBe("yes");
    expect(draftFor("We want to train an AI model to predict churn.", "purpose")?.value).toBe("ai");
  });
});

describe("where the people live, specifically", () => {
  it("keeps the UK apart from the EU/EEA", () => {
    expect(draftFor("All participants live in the United Kingdom.", "subjectLocations")?.value).toEqual(["uk"]);
  });

  it("reads where the customers live, not where the vendor sits", () => {
    const draft = draftFor("Our vendor is based in California; all customers live in Canada.", "subjectLocations");
    expect(draft?.value).toEqual(["other"]);
    expect(draft?.value).not.toContain("california");
  });

  /** The obligations catalog turns a location back into law; reading one from the other closes the loop. */
  it("does not turn a named regulation into a location", () => {
    for (const text of ["We must comply with GDPR.", "This falls under CCPA.", "HIPAA applies to us."]) {
      expect(draftFor(text, "subjectLocations")).toBeUndefined();
    }
  });

  it("reads a residence named after a vendor's location in the same place", () => {
    const text = "Our vendor is based in California. All customers live in California too.";
    expect(draftFor(text, "subjectLocations")?.value).toEqual(["california"]);
  });

  it("treats a regulation implied by a place or by patients as inferred, and a named one as stated", () => {
    expect(draftFor("All customers live in California.", "regulations")?.strength).toBe("weak");
    expect(draftFor("A clinic shares patient visit data.", "regulations")?.strength).toBe("weak");
    expect(draftFor("We must comply with GDPR.", "regulations")?.strength).toBe("strong");
  });

  it("still reads a plainly stated residence", () => {
    expect(draftFor("Our customers live in the European Union.", "subjectLocations")?.value).toEqual(["euEea"]);
  });
});

describe("a description that says almost nothing", () => {
  const VAGUE = "We are still deciding what this project will involve and who will run it.";

  it("never drafts a safeguard it cannot read", () => {
    for (const draft of suggestAnswers(VAGUE)) {
      expect(draft.strength).toBe("weak");
      expect(draft.evidence).toEqual([]);
      // "Not sure" is the only answer silence may produce.
      expect(draft.value).toBe("notSure");
    }
  });

  it("leaves the yes/no-only questions for the person to answer", () => {
    const fields = suggestAnswers(VAGUE).map((d) => d.field);
    expect(fields).not.toContain("combined");
    expect(fields).not.toContain("secondaryUse");
    expect(fields).not.toContain("purpose");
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
    expect(draftFor(text, "secondaryUse")).toBeUndefined();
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
