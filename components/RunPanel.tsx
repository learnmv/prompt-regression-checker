"use client";

import { useRef, useState, type FormEvent } from "react";
import RegressionReport from "@/components/RegressionReport";
import bundledSuite from "@/data/suite.json";
import { EXAMPLE_REPORT } from "@/lib/example-report";
import type { RunResponse } from "@/lib/types";

type ErrorBody = { error?: string; issues?: { path: string; message: string }[] };
type Report = { data: RunResponse; source: "run" | "example" };
const MAX_PROMPT_LENGTH = 1_000;

export default function RunPanel() {
  const [prompts, setPrompts] = useState({ promptA: "", promptB: "" });
  const [includeJudge, setIncludeJudge] = useState(false);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestInFlight = useRef(false);
  const promptsValid = Object.values(prompts).every(
    (prompt) => prompt.trim().length > 0 && prompt.length <= MAX_PROMPT_LENGTH,
  );

  function editPrompt(field: keyof typeof prompts, value: string) {
    setPrompts((current) => ({ ...current, [field]: value }));
    setError(null);
    setReport((current) => current?.source === "run" ? null : current);
  }

  function showExample() {
    if (requestInFlight.current) return;
    setReport({ data: EXAMPLE_REPORT, source: "example" });
    setError(null);
  }

  async function runComparison(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestInFlight.current || !promptsValid) return;

    requestInFlight.current = true;
    setRunning(true);
    setReport(null);
    setError(null);
    try {
      const response = await fetch(includeJudge ? "/api/run?judge=1" : "/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...bundledSuite, ...prompts }),
      });
      if (!response.ok) {
        const body: ErrorBody | null = await response.json().catch(() => null);
        const issues = body?.issues?.map(({ path, message }) => `${path}: ${message}`) ?? [];
        setError([body?.error ?? `Request failed (${response.status}).`, ...issues].join("\n"));
        return;
      }
      setReport({ data: await response.json() as RunResponse, source: "run" });
    } catch {
      setError("Could not complete the comparison. Your prompts are still here; try again.");
    } finally {
      requestInFlight.current = false;
      setRunning(false);
    }
  }

  return (
    <div className="demo-stack">
      <section className="editor-card" aria-labelledby="editor-title">
        <div className="editor-heading">
          <div>
            <h2 id="editor-title">Compare two prompts</h2>
            <p>{bundledSuite.name}</p>
          </div>
          <span className="suite-tag">{bundledSuite.cases.length} sample cases · {bundledSuite.models.length} models</span>
        </div>
        <form onSubmit={runComparison}>
          <p className="editor-help" id="prompt-help">
            Both prompts are required, up to 1,000 characters each. Don’t enter secrets or customer data.
          </p>
          <div className="prompt-fields">
            <label>
              <span className="prompt-label">Prompt A (baseline)</span>
              <textarea
                name="promptA"
                value={prompts.promptA}
                placeholder="Enter your current prompt"
                required
                maxLength={MAX_PROMPT_LENGTH}
                rows={5}
                disabled={running}
                aria-describedby="prompt-help"
                onChange={(event) => editPrompt("promptA", event.target.value)}
              />
            </label>
            <label>
              <span className="prompt-label">Prompt B (revision)</span>
              <textarea
                name="promptB"
                value={prompts.promptB}
                placeholder="Enter your revised prompt"
                required
                maxLength={MAX_PROMPT_LENGTH}
                rows={5}
                disabled={running}
                aria-describedby="prompt-help"
                onChange={(event) => editPrompt("promptB", event.target.value)}
              />
            </label>
          </div>
          <p className="judge-option">
            <label>
              <input
                type="checkbox"
                checked={includeJudge}
                disabled={running}
                aria-describedby="judge-help"
                onChange={(event) => setIncludeJudge(event.target.checked)}
              />{" "}Include semantic judge
            </label>{" "}
            <span id="judge-help">(if enabled on the server; up to 10 extra calls)</span>
          </p>
          <div className="prompt-actions">
            <button className="demo-button primary-button" type="submit" disabled={running || !promptsValid}>
              {running ? "Running…" : "Run comparison"}
            </button>
            <button className="demo-button secondary-button" type="button" disabled={running} onClick={showExample}>
              View example report
            </button>
          </div>
          <p className="editor-note">
            Running uses {bundledSuite.cases.length * bundledSuite.models.length * 2} model calls and may incur charges.
            The example uses no model calls.
          </p>
          {error && <p className="run-error" role="alert">{error}</p>}
        </form>
      </section>

      <p className="run-status" role="status">
        {running ? "Comparing both prompts across the sample cases…" : report?.source === "run" ? "Comparison report ready." : report ? "Example report ready." : ""}
      </p>
      {report && <RegressionReport key={report.source} data={report.data} source={report.source} />}
    </div>
  );
}
