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
    >
      <div className="step-panel">
        <p className="sample-note">
          Fictional examples. <Link href="/demo">Try a sample assessment</Link>
        </p>
        <PortfolioDashboard
          snapshot={demoPortfolio(new Date().toISOString())}
          demo
        />
      </div>
    </RegisterShell>
  );
}
