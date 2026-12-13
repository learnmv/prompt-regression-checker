import RunPanel from "@/components/RunPanel";

export default function Home() {
  return (
    <main className="demo-shell">
      <header className="demo-header">
        <p className="demo-eyebrow">Prompt evaluation</p>
        <h1>Prompt Regression Checker</h1>
        <p className="lead">
          Test a prompt revision against your baseline. See what passed, what got worse, and where a model failed to answer.
        </p>
      </header>
      <RunPanel />
    </main>
  );
}
