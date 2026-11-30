import { ASSESSMENT_TIMEOUT_MS, isAssessmentResult, isRecord, type AssessmentInput, type AssessmentResult } from "./assessment";
import { answersToInput } from "./register";

export type SharedAssessment = {
  input: AssessmentInput;
  result: AssessmentResult;
  version: number;
  savedAt: string;
  expiresAt: string;
};

export const SHARE_DAY_OPTIONS = [1, 7, 30, 90];
export const SHARE_DEFAULT_DAYS = 30;

export type ShareLink = {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  active: boolean;
};

export type CreatedShare = { id: string; token: string; createdAt: string; expiresAt: string };

export function isShareLink(value: unknown): value is ShareLink {
  return isRecord(value) && typeof value.id === "string" && typeof value.createdAt === "string"
    && typeof value.expiresAt === "string" && typeof value.active === "boolean"
    && (value.revokedAt === null || typeof value.revokedAt === "string");
}

/**
 * Anything that looks like owner identity is rejected rather than ignored, so a backend
 * change could not quietly start leaking it.
 */
export function toSharedAssessment(value: unknown): SharedAssessment | null {
  if (!isRecord(value) || value.readOnly !== true) return null;
  for (const forbidden of ["ownerId", "ownerName", "userId", "email", "createdBy", "description"]) {
    if (forbidden in value) return null;
  }
  const input = answersToInput(value.answers);
  if (!input || !isAssessmentResult(value.result)) return null;
  if (typeof value.version !== "number" || typeof value.savedAt !== "string"
    || typeof value.expiresAt !== "string") return null;
  return { input, result: value.result, version: value.version, savedAt: value.savedAt, expiresAt: value.expiresAt };
}

const SHARE_FAILED = "That didn't work. Try again.";

async function failure(response: Response | null): Promise<string> {
  const body = await response?.json().catch(() => null);
  return typeof body?.message === "string" ? body.message : SHARE_FAILED;
}

/** Resolves to the new link, or to the message to show. */
export async function createShare(versionId: string, days: number): Promise<CreatedShare | string> {
  const response = await fetch("/api/shares", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ versionId, days }),
    cache: "no-store", signal: AbortSignal.timeout(ASSESSMENT_TIMEOUT_MS),
  }).catch(() => null);
  if (!response?.ok) return failure(response);
  const body = await response.json().catch(() => null);
  return isRecord(body) && typeof body.token === "string" && typeof body.id === "string"
    && typeof body.createdAt === "string" && typeof body.expiresAt === "string"
    ? { id: body.id, token: body.token, createdAt: body.createdAt, expiresAt: body.expiresAt }
    : SHARE_FAILED;
}

/** Resolves to null once withdrawn, otherwise to the message to show. */
export async function revokeShare(linkId: string): Promise<string | null> {
  const response = await fetch(`/api/shares/${linkId}`, {
    method: "DELETE", cache: "no-store", signal: AbortSignal.timeout(ASSESSMENT_TIMEOUT_MS),
  }).catch(() => null);
  return response?.ok ? null : failure(response);
}
