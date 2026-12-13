import RunPanel from "@/components/RunPanel";

export default function Home() {
  return (
    <main>
      <h1>Prompt Regression Checker</h1>
      <p className="lead">
        Runs every test case with the old prompt (A) and the new prompt (B) on each model, applies the rule
        checks, and flags cases where B got worse.
      </p>
      <RunPanel />
    </main>
  );
}
