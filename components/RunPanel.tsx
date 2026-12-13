"use client";

import { useState, type FormEvent } from "react";
import sampleSuite from "@/data/suite.json";
import type { JudgeResult, PromptResult, RunResponse } from "@/lib/types";

type ErrorBody = { error?: string; issues?: { path: string; message: string }[] };
const MAX_PROMPT_LENGTH = 1_000;

function ResultCell({ result }: { result: PromptResult }) {
  if (result.pass === null) {
    return (
      <td>
        <span className="badge error">ERROR</span>
        <ul className="reasons"><li>{result.error}</li></ul>
      </td>
    );
  }

  const failed = result.checks.filter((c) => !c.pass);
  return (
    <td>
      <span className={`badge ${result.pass ? "pass" : "fail"}`}>{result.pass ? "PASS" : "FAIL"}</span>
      {failed.length > 0 && (
        <ul className="reasons">
          {failed.map((c) => (
            <li key={c.check}>
              <code>{c.check}</code>: {c.reason}
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary>output ({(result.latencyMs / 1000).toFixed(1)}s)</summary>
        <pre>{result.output}</pre>
      </details>
    </td>
  );
}

const skipReasons = {
  missing_variant: "A model call did not return an answer",
  missing_expect: "No expected result",
  input_limit: "Judge input exceeds the size limit",
  deadline: "Not enough time to start judging",
  inconclusive_reference: "Ticket and expected result were insufficient to judge",
};

const judgeErrors = {
  timeout: "Judge call timed out",
  gateway_error: "Judge call failed",
  invalid_output: "Judge returned an invalid result",
};

function JudgeCell({ result }: { result?: JudgeResult }) {
  if (!result || result.status !== "scored") {
    return (
      <td>
        <span className="badge error">{result?.status === "error" ? "ERROR" : "Not evaluated"}</span>
        {result && (
          <ul className="reasons">
            <li>{result.status === "error" ? judgeErrors[result.code] : skipReasons[result.reason]}</li>
          </ul>
        )}
      </td>
    );
  }

  return (
    <td>
      <div>A <span className={`badge ${result.a.pass ? "pass" : "fail"}`}>{result.a.pass ? "PASS" : "FAIL"}</span></div>
      <div>{result.a.reason}</div>
      <div>B <span className={`badge ${result.b.pass ? "pass" : "fail"}`}>{result.b.pass ? "PASS" : "FAIL"}</span></div>
      <div>{result.b.reason}</div>
      <div>Judged regression: <strong>{result.regressed ? "yes" : "no"}</strong></div>
    </td>
  );
}

export default function RunPanel() {
  const [promptA, setPromptA] = useState(sampleSuite.promptA);
  const [promptB, setPromptB] = useState(sampleSuite.promptB);
  const [includeJudge, setIncludeJudge] = useState(false);
  const [running, setRunning] = useState(false);
  const [data, setData] = useState<RunResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const promptsValid = [promptA, promptB].every(prompt => prompt.trim() && prompt.length <= MAX_PROMPT_LENGTH);

  function clearResults() {
    setError(null);
    setData(null);
  }

  function resetPrompts() {
    setPromptA(sampleSuite.promptA);
    setPromptB(sampleSuite.promptB);
    clearResults();
  }

  async function runComparison(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running || !promptsValid) return;
    setRunning(true);
    clearResults();
    try {
      const res = await fetch(includeJudge ? "/api/run?judge=1" : "/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...sampleSuite, promptA, promptB }),
      });
      if (!res.ok) {
        const err: ErrorBody | null = await res.json().catch(() => null);
        const issues = err?.issues?.map((i) => `${i.path}: ${i.message}`).join("\n");
        throw new Error([err?.error ?? `Request failed (${res.status})`, issues].filter(Boolean).join("\n"));
      }
      setData(await res.json() as RunResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <section>
      <form onSubmit={runComparison}>
        <p id="prompt-help">
          Both prompts are required, up to {MAX_PROMPT_LENGTH.toLocaleString("en-US")} characters each. The comparison
          uses the sample tickets and models. Model calls may incur charges; do not enter secrets or customer data.
        </p>
        <div className="prompt-fields">
          <label>
            Prompt A (baseline)
            <textarea
              name="promptA"
              value={promptA}
              required
              maxLength={MAX_PROMPT_LENGTH}
              rows={5}
              disabled={running}
              aria-describedby="prompt-help"
              onChange={(event) => { setPromptA(event.target.value); clearResults(); }}
            />
          </label>
          <label>
            Prompt B (revision)
            <textarea
              name="promptB"
              value={promptB}
              required
              maxLength={MAX_PROMPT_LENGTH}
              rows={5}
              disabled={running}
              aria-describedby="prompt-help"
              onChange={(event) => { setPromptB(event.target.value); clearResults(); }}
            />
          </label>
        </div>
        <p>
          <label>
            <input
              type="checkbox"
              checked={includeJudge}
              disabled={running}
              onChange={(event) => setIncludeJudge(event.target.checked)}
            />{" "}Include semantic judge
          </label>
          {" "}(requires server enablement; up to 10 extra calls)
        </p>
        <div className="prompt-actions">
          <button type="submit" disabled={running || !promptsValid}>
            {running ? "Running..." : "Run comparison"}
          </button>
          <button type="button" className="secondary-button" onClick={resetPrompts} disabled={running}>
            Reset to sample
          </button>
        </div>
      </form>

      {error && <div className="banner" role="alert">{error}</div>}

      {data && (
        <>
          <div className="summary">
            <div><strong>{data.suiteName}</strong><span>suite</span></div>
            <div><strong>{data.totalCalls}</strong><span>model calls attempted</span></div>
            <div><strong>{(data.durationMs / 1000).toFixed(1)}s</strong><span>time taken</span></div>
            <div><strong>{data.regressions}</strong><span>regressions</span></div>
            {data.failedCalls > 0 && <div><strong>{data.failedCalls}</strong><span>model errors</span></div>}
          </div>

          {data.failedCalls > 0 && (
            <div className="banner warn">
              {data.failedCalls} of {data.totalCalls} model calls returned errors. Affected rows were not compared.
            </div>
          )}

          {data.judge && (
            <p>
              <strong>Semantic judge:</strong> {data.judge.model}, {data.judge.attemptedCalls} calls attempted,{" "}
              {data.judge.evaluatedRows} evaluated, {data.judge.skippedRows} skipped, {data.judge.failedCalls} errors,{" "}
              {data.judge.regressions} judged regressions, {(data.judge.durationMs / 1000).toFixed(1)}s
            </p>
          )}

          <table>
            <thead>
              <tr>
                <th>Case</th>
                <th>Model</th>
                <th>A (old prompt)</th>
                <th>B (new prompt)</th>
                <th>B regressed</th>
                {data.judge && <th>Semantic judge</th>}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={`${row.caseId}|${row.model}`} className={row.regressed ? "regressed" : undefined}>
                  <td><code>{row.caseId}</code></td>
                  <td><code>{row.model}</code></td>
                  <ResultCell result={row.a} />
                  <ResultCell result={row.b} />
                  <td>
                    {row.a.pass === null || row.b.pass === null ? (
                      <span className="badge error">Not evaluated</span>
                    ) : (
                      <span className={`badge ${row.regressed ? "fail" : "pass"}`}>{row.regressed ? "YES" : "no"}</span>
                    )}
                  </td>
                  {data.judge && <JudgeCell result={row.judge} />}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
