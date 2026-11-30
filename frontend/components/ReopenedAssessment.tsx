import { AuthenticatedAssessment } from "./AuthenticatedAssessment";
import { type AssessmentPageProps, loadAssessmentPage } from "@/lib/register-page";
import { assessmentTitle } from "@/lib/register";
import { notFound } from "next/navigation";

/** Re-assessing adds versions to the same assessment; duplicating starts a new one from the same answers. */
export async function ReopenedAssessment({ page, mode }: { page: AssessmentPageProps; mode: "reassess" | "duplicate" }) {
  const { session, selected, latest, isOwner } = await loadAssessmentPage(page);
  if (!isOwner) notFound();
  const title = assessmentTitle(selected.input);
  const notice = mode === "reassess"
    ? <>Re-assessing “{title}”. The result is saved as version {latest.version + 1}.</>
    : <>Copy of “{title}” (version {selected.version}).</>;
  return <AuthenticatedAssessment session={session} reopened={{
    input: selected.input,
    saveTo: mode === "reassess" ? selected.assessmentId : null,
    notice: <>{notice} Descriptions aren’t saved, so describe the use case again.</>,
  }} />;
}
