import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoAssessment } from "../components/DemoAssessment";
import {
  CHOICE_FIELDS, CHOICE_QUESTIONS, DATA_TYPE_LABELS, QUESTION_LABELS, REGULATION_LABELS, SUBJECT_LOCATION_LABELS,
  scoringBody, type AssessmentInput,
} from "../lib/assessment";
import { DEMO_ASSESSMENT_ENDPOINT, DEMO_SCENARIOS, DEMO_SIMULATION_ENDPOINT, type DemoScenario } from "../lib/demo-scenarios";
import recorded from "./fixtures/demo-responses.json";

/**
 * The public journey from description to downloaded report, for each sample. The backend's answers are
 * recorded from the scoring rules (backend/tests/test_safeguards.py keeps them current), and the PDF is
 * rendered for real; only the browser's file save is captured.
 */

const pdf = vi.hoisted(() => ({ saved: [] as { name: string; content: string }[], failNext: false }));

vi.mock("jspdf", async (original) => {
  const { jsPDF } = await original<typeof import("jspdf")>();
  class CapturedPdf extends jsPDF {
    constructor(...args: ConstructorParameters<typeof jsPDF>) {
      if (pdf.failNext) {
        pdf.failNext = false;
        throw new Error("PDF engine failed");
      }
      super(...args);
      vi.spyOn(this as InstanceType<typeof jsPDF>, "save").mockImplementation((name = "") => {
        pdf.saved.push({ name, content: this.output() });
        return this;
      });
    }
  }
  return { jsPDF: CapturedPdf };
});

type Route = () => Response;
const json = (body: unknown, status = 200): Route => () => Response.json(body, { status });

function backendFor(scenario: DemoScenario): Record<string, Route> {
  const { result, simulation } = recorded[scenario.id as keyof typeof recorded];
  return { [DEMO_ASSESSMENT_ENDPOINT]: json(result), [DEMO_SIMULATION_ENDPOINT]: json(simulation) };
}

/** Answers each request from its route; a route given as a list answers in turn, repeating its last answer. */
function stubBackend(routes: Record<string, Route | Route[]>) {
  const calls: Record<string, number> = {};
  const fetchMock = vi.fn<typeof fetch>(async (url) => {
    const key = String(url);
    const route = routes[key];
    if (!route) throw new Error(`unexpected request to ${key}`);
    const answers = Array.isArray(route) ? route : [route];
    calls[key] = (calls[key] ?? 0) + 1;
    return answers[Math.min(calls[key], answers.length) - 1]();
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const group = (legend: string) => within(screen.getByRole("group", { name: legend }));

function describeUseCase(description: string) {
  fireEvent.change(screen.getByLabelText(/use-case description/i), { target: { value: description } });
  fireEvent.click(screen.getByRole("button", { name: /continue/i }));
}

function answerEveryQuestion(input: AssessmentInput) {
  input.dataTypes.forEach((key) =>
    fireEvent.click(group(QUESTION_LABELS.dataTypes).getByRole("checkbox", { name: DATA_TYPE_LABELS[key] })));
  fireEvent.change(screen.getByLabelText(QUESTION_LABELS.purpose, { exact: false }), { target: { value: input.purpose } });
  input.regulations.forEach((key) =>
    fireEvent.click(group(QUESTION_LABELS.regulations).getByRole("checkbox", { name: REGULATION_LABELS[key] })));
  input.subjectLocations.forEach((key) =>
    fireEvent.click(group(QUESTION_LABELS.subjectLocations).getByRole("checkbox", { name: SUBJECT_LOCATION_LABELS[key] })));
  CHOICE_FIELDS.forEach((field) => {
    const { legend, options } = CHOICE_QUESTIONS[field];
    fireEvent.click(group(legend).getByRole("radio", { name: (options as Record<string, string>)[input[field]] }));
  });
}

const assessRisk = () => fireEvent.click(screen.getByRole("button", { name: /assess risk/i }));
const downloadReport = () => fireEvent.click(screen.getAllByRole("button", { name: /download report/i }).at(-1)!);
const resultHeading = (level: string) => screen.findByRole("heading", { level: 2, name: new RegExp(`${level} risk`, "i") });

beforeEach(() => {
  sessionStorage.clear();
  pdf.saved = [];
  pdf.failNext = false;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.each(DEMO_SCENARIOS.map((scenario) => [scenario.expectedLevel, scenario] as const))(
  "the %s sample, entered by hand", (level, scenario) => {
    it("goes from description to a downloaded report", async () => {
      const fetchMock = stubBackend(backendFor(scenario));
      const { result } = recorded[scenario.id as keyof typeof recorded];
      render(<DemoAssessment />);

      describeUseCase(scenario.input.description);
      expect(screen.getByRole("heading", { level: 2, name: /how will the data be handled/i })).toBeTruthy();
      answerEveryQuestion(scenario.input);
      assessRisk();

      await resultHeading(level);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(DEMO_ASSESSMENT_ENDPOINT);
      // The same answers backend/tests/test_demo.py scores at this level.
      expect(JSON.parse(String(init?.body))).toEqual(JSON.parse(scoringBody(scenario.input)));
      const scoreCard = screen.getByRole("heading", { level: 3, name: /overall risk score/i }).parentElement!;
      expect(within(scoreCard).getByText(String(scenario.expectedScore))).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: /see recommendations/i }));
      expect(screen.getByRole("heading", { level: 2, name: /what to do before approval/i })).toBeTruthy();
      for (const recommendation of result.recommendations) {
        expect(screen.getAllByText(recommendation.title).length, recommendation.id).toBeGreaterThan(0);
      }

      downloadReport();
      await waitFor(() => expect(pdf.saved).toHaveLength(1));
      expect(pdf.saved[0].name).toBe("data-governance-assessment.pdf");
      expect(pdf.saved[0].content).toContain(`${level} RISK`);
    });
  },
);

describe("when something fails", () => {
  const [high] = DEMO_SCENARIOS;
  const reachRecommendations = async () => {
    render(<DemoAssessment />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(high.title) }));
    assessRisk();
    await resultHeading(high.expectedLevel);
    fireEvent.click(screen.getByRole("button", { name: /see recommendations/i }));
  };

  it.each([
    ["is unreachable", json({ message: "unavailable" }, 503)],
    ["answers with something other than a result", () => new Response("<html>Bad gateway</html>", { status: 200 })],
  ])("keeps the answers when the scoring service %s, then scores on retry", async (_, failure) => {
    stubBackend({ ...backendFor(high), [DEMO_ASSESSMENT_ENDPOINT]: [failure, backendFor(high)[DEMO_ASSESSMENT_ENDPOINT]] });
    render(<DemoAssessment />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(high.title) }));
    assessRisk();

    expect((await screen.findByRole("alert")).textContent).toMatch(/assessment service is unavailable.*try again/i);
    expect(screen.queryByRole("heading", { level: 2, name: /risk/i })).toBeNull();
    expect(group(CHOICE_QUESTIONS.custodyChange.legend).getByRole("radio", { checked: true })).toBeTruthy();

    assessRisk();
    await resultHeading(high.expectedLevel);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the assessment when the report can't be generated, then downloads on retry", async () => {
    stubBackend(backendFor(high));
    await reachRecommendations();

    pdf.failNext = true;
    downloadReport();
    expect((await screen.findByRole("alert")).textContent).toMatch(/report could not be generated.*still here/i);
    expect(pdf.saved).toHaveLength(0);
    expect(screen.getByRole("heading", { level: 2, name: /what to do before approval/i })).toBeTruthy();

    downloadReport();
    await waitFor(() => expect(pdf.saved).toHaveLength(1));
    expect(screen.queryByText(/report could not be generated/i)).toBeNull();
  });

  it("still shows recommendations and downloads the report when the what-if simulator is down", async () => {
    stubBackend({ ...backendFor(high), [DEMO_SIMULATION_ENDPOINT]: json({ message: "unavailable" }, 503) });
    await reachRecommendations();

    expect(screen.getAllByText(recorded[high.id as keyof typeof recorded].result.recommendations[0].title).length).toBeGreaterThan(0);
    downloadReport();
    await waitFor(() => expect(pdf.saved).toHaveLength(1));
  });
});
