import type { Metadata } from "next";
import Link from "next/link";
import { PortfolioDashboard } from "@/components/PortfolioDashboard";
import { RegisterShell } from "@/components/RegisterShell";
import { demoPortfolio } from "@/lib/portfolio-demo";

export const metadata: Metadata = {
  title: "Demo portfolio · Data Governance Readiness Analyzer",
};
export const dynamic = "force-dynamic";

export default function DemoPortfolioPage() {
  return (
    <RegisterShell
      section="Demo portfolio"
      title="Assessment portfolio"
      intro="Four fictional assessments across a clinic, a retail cooperative, and a university."
    >
      <p>
        <Link href="/demo">Try the questionnaire demo</Link> ·{" "}
        <Link href="/portfolio">Open your workspace portfolio</Link>
      </p>
      <PortfolioDashboard
        snapshot={demoPortfolio(new Date().toISOString())}
        demo
      />
    </RegisterShell>
  );
}
