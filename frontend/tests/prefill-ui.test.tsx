import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssessmentWizard } from "../components/AssessmentWizard";
import { CHOICE_FIELDS, CHOICE_QUESTIONS, PURPOSE_LABELS, QUESTION_LABELS, SUBJECT_LOCATION_LABELS } from "../lib/assessment";
import { stubAssessmentApi } from "./assessment-fixture";

/** Wording a rule can read: a vendor receiving readable records and keeping copies. */
const DESCRIPTION = "An outpatient clinic wants to send patient visit reasons and contact phone numbers "
  + "to an outside software vendor so the vendor can train an AI model. The vendor would receive "
  + "readable records, host them on its own platform and keep copies after the project ends.";

beforeEach(() => sessionStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function describeUseCase(text = DESCRIPTION) {
  fireEvent.change(screen.getByLabelText(/use-case description/i), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: /continue/i }));
}

/** Answers every question the drafts left open, as a person would before scoring. */
function answerWhateverIsLeft() {
  for (const label of [QUESTION_LABELS.dataTypes, QUESTION_LABELS.regulations, QUESTION_LABELS.subjectLocations]) {
    const group = screen.getByRole("group", { name: label });
    if (within(group).queryAllByRole("checkbox", { checked: true }).length === 0) {
      const notSure = within(group).queryByRole("checkbox", { name: "Not sure" });
      fireEvent.click(notSure ?? within(group).getAllByRole("checkbox")[0]);
    }
  }
  for (const field of CHOICE_FIELDS) {
    const group = screen.getByRole("group", { name: CHOICE_QUESTIONS[field].legend });
    if (within(group).queryAllByRole("radio", { checked: true }).length === 0) {
      fireEvent.click(within(group).getByRole("radio", { name: Object.values(CHOICE_QUESTIONS[field].options)[0] }));
    }
  }
}

function draftCard() {
  return screen.getByRole("heading", { name: /drafted from your description/i }).closest(".card") as HTMLElement;
}

describe("drafting answers from the description", () => {
  it("offers drafts once the description is written", () => {
    render(<AssessmentWizard />);
    describeUseCase();

    const card = draftCard();
    expect(within(card).getByText(PURPOSE_LABELS.ai)).toBeTruthy();
    expect(within(card).getByText(CHOICE_QUESTIONS.participants.options.onePartner)).toBeTruthy();
  });

  it("quotes the words each draft came from", () => {
    render(<AssessmentWizard />);
    describeUseCase();

    const marks = draftCard().querySelectorAll("mark");
    expect(marks.length).toBeGreaterThan(0);
    const quoted = Array.from(marks).map((m) => m.textContent?.toLowerCase() ?? "");
    expect(quoted.some((text) => DESCRIPTION.toLowerCase().includes(text))).toBe(true);
  });

  it("leaves the questionnaire untouched until a draft is accepted", () => {
    render(<AssessmentWizard />);
    describeUseCase();

    const purpose = screen.getByLabelText(QUESTION_LABELS.purpose, { exact: false }) as HTMLSelectElement;
    expect(purpose.value).toBe("");

    const row = within(draftCard()).getByText(QUESTION_LABELS.purpose).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: /use this/i }));
    expect(purpose.value).toBe("ai");
  });

  it("drops a draft the person says they will answer themselves, without filling it", () => {
    render(<AssessmentWizard />);
    describeUseCase();

    const row = within(draftCard()).getByText(QUESTION_LABELS.purpose).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: /answer it/i }));

    expect(within(draftCard()).queryByText(QUESTION_LABELS.purpose)).toBeNull();
    expect((screen.getByLabelText(QUESTION_LABELS.purpose, { exact: false }) as HTMLSelectElement).value).toBe("");
  });

  it("accepts every draft at once and then has nothing left to confirm", () => {
    render(<AssessmentWizard />);
    describeUseCase();

    fireEvent.click(within(draftCard()).getByRole("button", { name: /accept all/i }));
    expect(screen.queryByRole("heading", { name: /drafted from your description/i })).toBeNull();
    expect((screen.getByLabelText(QUESTION_LABELS.purpose, { exact: false }) as HTMLSelectElement).value).toBe("ai");
  });

  it("quotes nothing for a description nothing matches", () => {
    render(<AssessmentWizard />);
    describeUseCase("We are still deciding what this project will involve and who runs it.");
    // Only "Not sure" drafts remain, so every row is an inference, never a quotation.
    expect(draftCard().querySelectorAll("mark").length).toBe(0);
  });
});

describe("what the drafts card shows", () => {
  it("names locations in the questionnaire's own words, not option codes", () => {
    render(<AssessmentWizard />);
    describeUseCase("Our customers live in the European Union and we run analytics on sign-ups.");

    const card = draftCard();
    expect(within(card).getByText(SUBJECT_LOCATION_LABELS.euEea)).toBeTruthy();
    expect(within(card).queryByText(/euEea|otherUsStates/)).toBeNull();
  });

  /** The whole point of the rewrite: silence must not become a safeguard. */
  it("cannot turn a vague description into assumed safeguards", () => {
    render(<AssessmentWizard />);
    describeUseCase("We are still deciding what this project will involve and who will run it.");

    fireEvent.click(within(draftCard()).getByRole("button", { name: /accept all/i }));

    for (const field of ["combined", "secondaryUse"] as const) {
      const group = screen.getByRole("group", { name: CHOICE_QUESTIONS[field].legend });
      expect(within(group).queryAllByRole("radio", { checked: true })).toHaveLength(0);
    }
    for (const field of ["retainedArtifacts", "smallResults"] as const) {
      const group = screen.getByRole("group", { name: CHOICE_QUESTIONS[field].legend });
      // Either unanswered, or "Not sure" — never a low-risk answer nobody wrote down.
      const no = within(group).getByRole("radio", { name: "No" }) as HTMLInputElement;
      expect(no.checked).toBe(false);
    }
  });
});

describe("what leaves the browser", () => {
  it("makes no network request while drafting", () => {
    const fetchMock = stubAssessmentApi();
    render(<AssessmentWizard />);
    describeUseCase();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the answer a person typed, never the draft they left unresolved", async () => {
    const fetchMock = stubAssessmentApi();
    render(<AssessmentWizard />);
    describeUseCase();

    // Leave the purpose draft ("AI model training") unresolved and answer it by hand.
    const purposeRow = within(draftCard()).getByText(QUESTION_LABELS.purpose).closest("li") as HTMLElement;
    fireEvent.click(within(purposeRow).getByRole("button", { name: /answer it/i }));
    fireEvent.change(screen.getByLabelText(QUESTION_LABELS.purpose, { exact: false }), { target: { value: "analytics" } });

    fireEvent.click(within(draftCard()).getByRole("button", { name: /accept all/i }));
    answerWhateverIsLeft();

    fireEvent.click(screen.getByRole("button", { name: /assess risk/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body.purpose).toBe("analytics");
  });

  it("never sends the description to the scoring API", async () => {
    const fetchMock = stubAssessmentApi();
    render(<AssessmentWizard />);
    describeUseCase();
    fireEvent.click(within(draftCard()).getByRole("button", { name: /accept all/i }));
    answerWhateverIsLeft();

    fireEvent.click(screen.getByRole("button", { name: /assess risk/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const body = (fetchMock.mock.calls[0][1] as RequestInit).body as string;
    expect(body).not.toContain("outpatient clinic");
    expect(body).not.toContain("readable records");
    expect(JSON.parse(body)).not.toHaveProperty("description");
  });
});
