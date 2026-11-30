import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PortfolioDashboard } from "../components/PortfolioDashboard";
import { demoPortfolio } from "../lib/portfolio-demo";
import { EMPTY_FILTERS, portfolioSummary, reviewDue } from "../lib/portfolio";
import { expectNoViolations } from "./axe";

const snapshot = demoPortfolio("2026-11-23T12:00:00Z");
afterEach(cleanup);

it("counts latest shared projects once and ignores old risk factors", () => {
  const summary = portfolioSummary(snapshot, EMPTY_FILTERS);
  expect(summary.projects).toHaveLength(4);
  expect(summary.risks).toEqual({ LOW: 1, MEDIUM: 2, HIGH: 1 });
  expect(summary.statuses.approved).toBe(2);
  expect(summary.overdue).toBe(1);
  expect(
    summary.factors.find((f) => f.label === "Identifiable artifacts retained")
      ?.count,
  ).toBe(2);
  expect(
    summary.projects
      .find((p) => p.latest.assessmentId === "demo-1")
      ?.history.map((v) => v.score),
  ).toEqual([86, 48]);
});

it("combines owner, status, inclusive dates and overdue filters across all summaries", () => {
  const date = snapshot.versions[1].savedAt.slice(0, 10);
  const summary = portfolioSummary(snapshot, {
    owner: "morgan@clinic.example",
    status: "approved",
    from: date,
    to: date,
    overdue: true,
  });
  expect(summary.projects).toHaveLength(1);
  expect(summary.risks).toEqual({ LOW: 0, MEDIUM: 1, HIGH: 0 });
  expect(summary.factors.every((f) => f.count === 1)).toBe(true);
  expect(summary.projects[0].history).toHaveLength(2);
  expect(
    portfolioSummary(snapshot, {
      ...EMPTY_FILTERS,
      from: "2026-12-01",
      to: "2026-01-01",
    }).invalidRange,
  ).toBe(true);
});

it("handles UTC boundaries, due today, leap days and configurable intervals", () => {
  expect(
    reviewDue("2024-02-29T23:59:59Z", 365, "2025-02-28T00:00:00Z"),
  ).toMatchObject({ dueDate: "2025-02-28", days: 0, label: "Due today" });
  expect(
    reviewDue("2026-11-01T23:59:59Z", 30, "2026-12-02T00:00:00Z"),
  ).toMatchObject({ days: -1, label: "Overdue by 1 day" });
  expect(
    reviewDue("2026-11-01T00:00:00Z", 30, "2026-11-30T23:59:59Z").label,
  ).toBe("Due in 1 day");
});

it("does not merge different rubric versions or count duplicate factors twice", () => {
  const versions = snapshot.versions.map((v) => ({
    ...v,
    factors: [...v.factors, ...v.factors],
  }));
  versions[3] = { ...versions[3], rulesVersion: "3.0" };
  const factors = portfolioSummary(
    { ...snapshot, versions },
    EMPTY_FILTERS,
  ).factors;
  expect(
    factors
      .filter((f) => f.label === "One outside organization")
      .map((f) => f.count)
      .sort(),
  ).toEqual([1, 2]);
});

it("updates the visible list and counts then clears filters", () => {
  render(<PortfolioDashboard snapshot={snapshot} demo />);
  expect(screen.getByRole("status").textContent).toContain(
    "Showing 4 of 4 assessments",
  );
  fireEvent.change(screen.getByLabelText("Owner email"), {
    target: { value: "alex@retail.example" },
  });
  fireEvent.change(screen.getByLabelText("Status"), {
    target: { value: "in_review" },
  });
  expect(screen.getByRole("status").textContent).toContain(
    "Showing 1 of 4 assessments",
  );
  expect(
    within(screen.getByRole("table", { name: /Latest shared/ })).getAllByRole(
      "row",
    ),
  ).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  fireEvent.click(screen.getByLabelText("Overdue only"));
  expect(screen.getByRole("status").textContent).toContain("1 overdue");
  expect(screen.getByText("Overdue by 30 days")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Saved from (UTC)"), {
    target: { value: "2027-01-01" },
  });
  fireEvent.change(screen.getByLabelText("Saved through (UTC)"), {
    target: { value: "2026-01-01" },
  });
  expect(screen.getByRole("alert").textContent).toContain("start date");
  expect(screen.getByText(/No assessments match/)).toBeTruthy();
});

it("shows history, flags rule changes, and distinguishes an empty workspace", () => {
  const versions = snapshot.versions.map((v, i) =>
    i === 0 ? { ...v, rulesVersion: "1.0" } : v,
  );
  const view = render(
    <PortfolioDashboard snapshot={{ ...snapshot, versions }} demo />,
  );
  expect(screen.getByText(/38 points lower/)).toBeTruthy();
  expect(screen.getByText(/Scoring rules changed/)).toBeTruthy();
  view.rerender(
    <PortfolioDashboard snapshot={{ ...snapshot, versions: [] }} demo />,
  );
  expect(screen.getByText(/No assessments have been shared/)).toBeTruthy();
});

it("passes axe checks with populated, expanded, empty and invalid-filter states", async () => {
  const view = render(
    <main>
      <h1>Portfolio</h1>
      <PortfolioDashboard snapshot={snapshot} demo />
    </main>,
  );
  view.container.querySelectorAll("details").forEach((el) => {
    el.open = true;
  });
  await expectNoViolations(view.container);
  fireEvent.change(screen.getByLabelText("Saved from (UTC)"), {
    target: { value: "2027-01-01" },
  });
  fireEvent.change(screen.getByLabelText("Saved through (UTC)"), {
    target: { value: "2026-01-01" },
  });
  await expectNoViolations(view.container);
  view.rerender(
    <main>
      <h1>Portfolio</h1>
      <PortfolioDashboard snapshot={{ ...snapshot, versions: [] }} demo />
    </main>,
  );
  await expectNoViolations(view.container);
});


it("clearly labels unavailable emails without confusing them with account IDs", () => {
  const versions = snapshot.versions.map(v => ({...v, ownerEmail: null}));
  render(<PortfolioDashboard snapshot={{...snapshot, versions}} demo />);
  expect(screen.getByRole("columnheader", {name: "Owner email"})).toBeTruthy();
  expect(screen.getByRole("option", {name: `Email unavailable (account ${versions[0].ownerId})`})).toBeTruthy();
});

it("shows a capacity notice instead of incomplete counts or histories", async () => {
  const view = render(<main><h1>Portfolio</h1><PortfolioDashboard snapshot={{...snapshot, limitExceeded: true, versions: []}} /></main>);
  expect(screen.getByRole("alert").textContent).toContain("1000 shared versions");
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByText(/No assessments have been shared/)).toBeNull();
  expect(screen.getByRole("link", {name: "Review shared assessments"}).getAttribute("href")).toBe("/reviews");
  await expectNoViolations(view.container);
});

it("preserves all versions without mutating the source when grouping a long history", () => {
  const versions = Array.from({length: 1000}, (_, i) => Object.freeze({
    ...snapshot.versions[0], id: `version-${i}`, version: 1000-i,
  }));
  const summary = portfolioSummary({...snapshot, versions}, EMPTY_FILTERS);
  expect(summary.total).toBe(1);
  expect(summary.projects[0].latest.version).toBe(1000);
  expect(summary.projects[0].history).toHaveLength(1000);
  expect(summary.projects[0].history[0].version).toBe(1);
  expect(versions[0].version).toBe(1000);
});
