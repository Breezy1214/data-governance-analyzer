import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComplianceExports } from "../components/ComplianceExports";
import { assessmentResult, completeInput as input } from "./assessment-fixture";

const saved: string[] = [];

beforeEach(() => {
  saved.length = 0;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    if (this.download) saved.push(this.download);
  });
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: () => "blob:test",
    revokeObjectURL: () => {},
  });
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const wordButton = () => screen.getAllByRole("button", { name: /Word/ })[0];

describe("downloading an export", () => {
  it("saves a file named for the document", async () => {
    render(<ComplianceExports input={input} result={assessmentResult} />);
    fireEvent.click(screen.getAllByRole("button", { name: /JSON/ })[0]);
    await waitFor(() => expect(saved).toEqual(["dpia-gdpr-article-35.json"]));
  });

  it("says so when an export cannot be built, without saving a file", async () => {
    render(<ComplianceExports input={input} result={{ ...assessmentResult, recommendations: null as never }} />);
    fireEvent.click(screen.getAllByRole("button", { name: /JSON/ })[0]);
    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toMatch(/could not be built/i);
    expect(saved).toEqual([]);
  });

  it("re-enables the buttons after a failure", async () => {
    render(<ComplianceExports input={input} result={{ ...assessmentResult, recommendations: null as never }} />);
    fireEvent.click(screen.getAllByRole("button", { name: /JSON/ })[0]);
    await screen.findByRole("alert");
    await waitFor(() => expect((wordButton() as HTMLButtonElement).disabled).toBe(false));
  });

  it("does not save a file once the assessment it was built from is gone", async () => {
    const { unmount } = render(<ComplianceExports input={input} result={assessmentResult} />);
    fireEvent.click(wordButton());
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(saved).toEqual([]);
  });

  it("abandons an in-flight export when the assessment changes", async () => {
    const { rerender } = render(<ComplianceExports input={input} result={assessmentResult} />);
    fireEvent.click(wordButton());
    rerender(<ComplianceExports input={{ ...input, purpose: "analytics" }} result={assessmentResult} />);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(saved).toEqual([]);
    expect((wordButton() as HTMLButtonElement).disabled).toBe(false);
  });
});
