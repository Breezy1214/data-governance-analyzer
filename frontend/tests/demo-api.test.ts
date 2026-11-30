import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { POST } from "../app/api/demo/assessments/route";

function request() {
  return new Request("http://localhost:3000/api/demo/assessments", {
    method: "POST", headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" }, body: "{}",
  });
}

beforeEach(() => {
  vi.stubEnv("API_BASE_URL", "https://api.example.test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("answers 503 without details when the API can't be reached", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("connect ECONNREFUSED 10.0.0.7:443"); }));
  const response = await POST(request());
  expect(response.status).toBe(503);
  expect(await response.text()).not.toMatch(/ECONNREFUSED|10\.0\.0\.7/);
});

it("answers 503 when the API address isn't configured", async () => {
  vi.stubEnv("API_BASE_URL", "");
  vi.stubGlobal("fetch", vi.fn());
  expect((await POST(request())).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});

it("relays the API's status and Retry-After when it throttles", async () => {
  vi.stubGlobal("fetch", vi.fn(async () =>
    Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "60" } })));
  const response = await POST(request());
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("60");
});
