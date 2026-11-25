import { isAssessmentResult, isRecord, type AssessmentResult } from "./assessment";
import { answersToInput } from "./register";
import type { AssessmentInput } from "./assessment";

/** A shared assessment as the public endpoint returns it: no owner, no reviewer, read-only. */
export type SharedAssessment = {
  input: AssessmentInput;
  result: AssessmentResult;
  version: number;
  savedAt: string;
  expiresAt: string;
};

export const SHARE_MIN_DAYS = 1;
export const SHARE_MAX_DAYS = 90;
export const SHARE_DEFAULT_DAYS = 30;

export type ShareLink = {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  active: boolean;
};

export function isShareLink(value: unknown): value is ShareLink {
  return isRecord(value) && typeof value.id === "string" && typeof value.createdAt === "string"
    && typeof value.expiresAt === "string" && typeof value.active === "boolean"
    && (value.revokedAt === null || typeof value.revokedAt === "string");
}

/**
 * The shape check for an anonymous read. The description is never saved, so a shared
 * assessment cannot carry one; anything that looks like owner identity is rejected
 * rather than ignored, so a backend change could not quietly start leaking it.
 */
export function toSharedAssessment(value: unknown): SharedAssessment | null {
  if (!isRecord(value) || value.readOnly !== true) return null;
  for (const forbidden of ["ownerId", "ownerName", "userId", "email", "createdBy", "description"]) {
    if (forbidden in value) return null;
  }
  const input = answersToInput(value.answers);
  const result = { ...(isRecord(value.result) ? value.result : {}) };
  if (!input || !isAssessmentResult(result)) return null;
  if (typeof value.version !== "number" || typeof value.savedAt !== "string"
    || typeof value.expiresAt !== "string") return null;
  return { input, result, version: value.version, savedAt: value.savedAt, expiresAt: value.expiresAt };
}
