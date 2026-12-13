"use client";

import { useState } from "react";
import sampleSuite from "@/data/suite.json";
import type { PromptResult, RunResponse } from "@/lib/types";

type ErrorBody = { error?: string; issues?: { path: string; message: string }[] };

function ResultCell({ result }: { result: PromptResult }) {
  const failed = result.checks.filter((c) => !c.pass);
  return (
    <td>
      <span className={`badge ${result.pass ? "pass" : "fail"}`}>{result.pass ? "PASS" : "FAIL"}</span>
      {result.error && <ul className="reasons"><li>model error: {result.error}</li></ul>}
      {failed.length > 0 && (
        <ul className="reasons">
          {failed.map((c) => (
            <li key={c.check}>
              <code>{c.check}</code>: {c.reason}
            </li>
          ))}
        </ul>
      )}
      {!result.error && (
        <details>
          <summary>output ({(result.latencyMs / 1000).toFixed(1)}s)</summary>
          <pre>{result.output}</pre>
        </details>
      )}
    </td>
  );
}

export default function RunPanel() {
  const [running, setRunning] = useState(false);
  const [data, setData] = useState<RunResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runSample() {
    setRunning(true);
    setError(null);
    setData(null);
    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sampleSuite),
      });
      const body = await res.json();
      if (!res.ok) {
        const err = body as ErrorBody;
        const issues = err.issues?.map((i) => `${i.path}: ${i.message}`).join("\n");
        throw new Error([err.error ?? `Request failed (${res.status})`, issues].filter(Boolean).join("\n"));
      }
      setData(body as RunResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  const firstCallError = data?.rows.flatMap((r) => [r.a.error, r.b.error]).find(Boolean);

  return (
    <section>
      <button onClick={runSample} disabled={running}>
        {running ? "Running..." : "Run sample"}
      </button>

      {error && <div className="banner">{error}</div>}

      {data && (
        <>
          <div className="summary">
            <div><strong>{data.suiteName}</strong><span>suite</span></div>
            <div><strong>{data.totalCalls}</strong><span>model calls</span></div>
            <div><strong>{(data.durationMs / 1000).toFixed(1)}s</strong><span>time taken</span></div>
            <div><strong>{data.regressions} / {data.rows.length}</strong><span>regressions</span></div>
            {data.failedCalls > 0 && <div><strong>{data.failedCalls}</strong><span>failed calls</span></div>}
          </div>

          {firstCallError && (
            <div className="banner warn">
              {data.failedCalls} of {data.totalCalls} model calls failed. First error: {firstCallError}
            </div>
          )}

          <table>
            <thead>
              <tr>
                <th>Case</th>
                <th>Model</th>
                <th>A (old prompt)</th>
                <th>B (new prompt)</th>
                <th>B regressed</th>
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
                    <span className={`badge ${row.regressed ? "fail" : "pass"}`}>{row.regressed ? "YES" : "no"}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
