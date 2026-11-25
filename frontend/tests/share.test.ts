import { describe, expect, it } from "vitest";
import { isShareLink, toSharedAssessment } from "../lib/share";
import { assessmentResult, completeInput as input } from "./assessment-fixture";

/** What the public endpoint returns for a live link. */
const shared = {
  assessmentId: "2f6f8a0e-0000-4000-8000-00000000abcd",
  version: 3,
  status: "approved",
  score: assessmentResult.score,
  level: assessmentResult.level,
  answers: { ...input, description: undefined } as Record<string, unknown>,
  result: assessmentResult,
  savedAt: "2026-11-20T09:30:00.000Z",
  rulesVersion: "2.0",
  mappingVersion: "2.0",
  expiresAt: "2026-12-20T09:30:00.000Z",
  readOnly: true,
};

delete shared.answers.description;

describe("reading a shared assessment", () => {
  it("accepts the public endpoint's shape", () => {
    const parsed = toSharedAssessment(shared);
    expect(parsed?.version).toBe(3);
    expect(parsed?.result.score).toBe(assessmentResult.score);
  });

  it("refuses anything not marked read-only", () => {
    expect(toSharedAssessment({ ...shared, readOnly: false })).toBeNull();
    expect(toSharedAssessment({ ...shared, readOnly: undefined })).toBeNull();
  });

  /**
   * Rejected rather than stripped: if the backend ever started sending owner identity,
   * failing loudly is safer than quietly rendering a page that happens to ignore it.
   */
  it.each(["ownerId", "ownerName", "userId", "email", "createdBy", "description"])(
    "refuses a payload carrying %s",
    (field) => {
      expect(toSharedAssessment({ ...shared, [field]: "anything" })).toBeNull();
    },
  );

  it("refuses a missing or malformed result", () => {
    expect(toSharedAssessment({ ...shared, result: {} })).toBeNull();
    expect(toSharedAssessment({ ...shared, answers: {} })).toBeNull();
    expect(toSharedAssessment(null)).toBeNull();
  });

  it("refuses a payload with no expiry", () => {
    const withoutExpiry = { ...shared, expiresAt: undefined };
    expect(toSharedAssessment(withoutExpiry)).toBeNull();
  });
});

describe("a link in the owner's list", () => {
  const link = {
    id: "1f6f8a0e-0000-4000-8000-00000000abcd",
    createdAt: "2026-11-20T09:30:00.000Z",
    expiresAt: "2026-12-20T09:30:00.000Z",
    revokedAt: null,
    active: true,
  };

  it("is accepted in both active and withdrawn states", () => {
    expect(isShareLink(link)).toBe(true);
    expect(isShareLink({ ...link, revokedAt: "2026-11-21T09:30:00.000Z", active: false })).toBe(true);
  });

  it("rejects a malformed row", () => {
    expect(isShareLink({ ...link, active: "yes" })).toBe(false);
    expect(isShareLink({ ...link, id: 7 })).toBe(false);
    expect(isShareLink(null)).toBe(false);
  });
});
