"use client";

import { useState } from "react";
import sampleSuite from "@/data/suite.json";
import type { PromptResult, RunResponse } from "@/lib/types";

type ErrorBody = { error?: string; issues?: { path: string; message: string }[] };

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
      <button onClick={runSample} disabled={running}>
        {running ? "Running..." : "Run sample"}
      </button>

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
                    {row.a.pass === null || row.b.pass === null ? (
                      <span className="badge error">Not evaluated</span>
                    ) : (
                      <span className={`badge ${row.regressed ? "fail" : "pass"}`}>{row.regressed ? "YES" : "no"}</span>
                    )}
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
