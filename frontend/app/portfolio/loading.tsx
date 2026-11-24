import { RegisterShell } from "@/components/RegisterShell";

export default function LoadingPortfolio() {
  return (
    <RegisterShell
      section="Portfolio"
      current="/portfolio"
      title="Assessment portfolio"
    >
      <p role="status" aria-busy="true">
        Loading workspace assessments…
      </p>
    </RegisterShell>
  );
}
