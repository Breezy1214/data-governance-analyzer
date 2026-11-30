import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareLinks } from "../components/ShareLinks";

const VERSION = "2f6f8a0e-0000-4000-8000-00000000abcd";
const LINK_ID = "1f6f8a0e-0000-4000-8000-00000000abcd";

const active = {
  id: LINK_ID,
  createdAt: "2026-11-20T09:30:00.000Z",
  expiresAt: "2026-12-20T09:30:00.000Z",
  revokedAt: null,
  active: true,
};

function stubApi(handlers: { revokeOk?: boolean } = {}) {
  const calls: { url: string; method: string; body?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body as string | undefined });
    if (init?.method === "POST") {
      return new Response(JSON.stringify({
        id: LINK_ID, token: "tok_abc123", createdAt: active.createdAt, expiresAt: active.expiresAt,
      }), { status: 201 });
    }
    if (init?.method === "DELETE") {
      return new Response(null, { status: handlers.revokeOk === false ? 404 : 204 });
    }
    throw new Error(`Unexpected request to ${url}`);
  }));
  return calls;
}

beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, origin: "https://analyzer.test" });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("creating a share link", () => {
  it("shows the full URL once, and says it cannot be shown again", async () => {
    stubApi();
    render(<ShareLinks versionId={VERSION} initial={[]} />);

    fireEvent.click(screen.getByRole("button", { name: /create link/i }));

    await screen.findByText(/shown once and cannot be shown again/i);
    expect(screen.getByText("https://analyzer.test/shared/tok_abc123")).toBeTruthy();
  });

  it("sends the chosen expiry", async () => {
    const calls = stubApi();
    render(<ShareLinks versionId={VERSION} initial={[]} />);

    fireEvent.change(screen.getByLabelText(/link expires after/i), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: /create link/i }));

    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const posted = JSON.parse(calls.find((c) => c.method === "POST")!.body!);
    expect(posted).toEqual({ versionId: VERSION, days: 7 });
  });

  it("reports a failure without showing a link", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<ShareLinks versionId={VERSION} initial={[]} />);

    fireEvent.click(screen.getByRole("button", { name: /create link/i }));

    await screen.findByRole("alert");
    expect(screen.queryByText(/shown once/i)).toBeNull();
  });
});

describe("the list of existing links", () => {
  it("shows status and dates but no URL", () => {
    render(<ShareLinks versionId={VERSION} initial={[active]} />);

    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getByText(/1 active/)).toBeTruthy();
    expect(screen.queryByText(/\/shared\//)).toBeNull();
  });

  it("labels a withdrawn link as withdrawn and offers no way to reuse it", () => {
    render(<ShareLinks versionId={VERSION} initial={[{ ...active, revokedAt: "2026-11-21T09:30:00.000Z", active: false }]} />);

    expect(screen.getByText("Withdrawn")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /withdraw/i })).toBeNull();
  });

  it("distinguishes an expired link from a withdrawn one", () => {
    render(<ShareLinks versionId={VERSION} initial={[{ ...active, active: false }]} />);
    expect(screen.getByText("Expired")).toBeTruthy();
  });
});

describe("withdrawing a link", () => {
  it("calls the API and drops the copied URL", async () => {
    const calls = stubApi();
    render(<ShareLinks versionId={VERSION} initial={[]} />);

    fireEvent.click(screen.getByRole("button", { name: /create link/i }));
    await screen.findByText(/shown once/i);

    fireEvent.click(await screen.findByRole("button", { name: /withdraw/i }));

    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    await waitFor(() => expect(screen.queryByText(/shown once/i)).toBeNull());
  });

  it("keeps a new link's URL on screen when an older link is withdrawn", async () => {
    const older = { ...active, id: "0f6f8a0e-0000-4000-8000-00000000abcd" };
    const calls = stubApi();
    render(<ShareLinks versionId={VERSION} initial={[older]} />);

    fireEvent.click(screen.getByRole("button", { name: /create link/i }));
    await screen.findByText(/shown once/i);
    await waitFor(() => expect(screen.getAllByRole("button", { name: /withdraw/i })).toHaveLength(2));

    fireEvent.click(screen.getAllByRole("button", { name: /withdraw/i })[1]);

    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith(older.id))).toBe(true));
    expect(screen.getByText(/shown once/i)).toBeTruthy();
  });

  it("says so if withdrawing fails", async () => {
    stubApi({ revokeOk: false });
    render(<ShareLinks versionId={VERSION} initial={[active]} />);

    fireEvent.click(screen.getByRole("button", { name: /withdraw/i }));

    await screen.findByRole("alert");
  });
});
