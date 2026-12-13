import RunPanel from "@/components/RunPanel";
import { loadEdgeSuite } from "@/lib/edge-suites";
import { getSampleSuites } from "@/lib/sample-suites";

export const dynamic = "force-dynamic";

export default async function Home() {
  const suites = getSampleSuites(await loadEdgeSuite());
  return (
    <main className="demo-shell">
      <header className="demo-header">
        <p className="demo-eyebrow">Prompt evaluation</p>
        <h1>Prompt Regression Checker</h1>
        <p className="lead">
          Test a prompt revision against your baseline. See what passed, what got worse, and where a model failed to answer.
        </p>
      </header>
      <RunPanel suites={suites} />
    </main>
  );
}
