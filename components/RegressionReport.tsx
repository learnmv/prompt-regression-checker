"use client";

import { useId, useRef, useState } from "react";
import { buildReportView, type ReportFilter } from "@/lib/report-view";
import type { CheckResult, JudgeResult, PromptResult, RunResponse } from "@/lib/types";
import styles from "./RegressionReport.module.css";

type Props = { data: RunResponse; source: "run" | "example" };
type Tone = "good" | "bad" | "warn" | "neutral";
type ReportEntry = ReturnType<typeof buildReportView>["rowsByFilter"]["all"][number];

const countFormat = new Intl.NumberFormat("en-US");
const pairCount = (count: number) => `${countFormat.format(count)} ${count === 1 ? "pair" : "pairs"}`;
const secondsFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const seconds = (milliseconds: number) => `${secondsFormat.format(milliseconds / 1000)} s`;
const filters: { key: ReportFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "regressions", label: "Regressions" },
  { key: "errors", label: "Errors" },
];

const skipReasons: Record<Extract<JudgeResult, { status: "skipped" }>["reason"], string> = {
  missing_variant: "A model call did not return an answer.",
  missing_expect: "This case has no expected result.",
  input_limit: "The input exceeded the judge’s size limit.",
  deadline: "There was not enough time to start judging.",
  inconclusive_reference: "The input and expected result did not give the judge enough information.",
  not_selected: "The judge scores at most 10 pairs per run and this pair was not selected.",
};

const judgeErrors: Record<Extract<JudgeResult, { status: "error" }>["code"], string> = {
  timeout: "The judge call timed out.",
  gateway_error: "The judge call failed.",
  invalid_output: "The judge returned an invalid result.",
};

function Status({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`${styles.status} ${styles[tone]}`}>{children}</span>;
}

function Metric({ label, value, tone = "neutral" }: { label: string; value: number; tone?: Tone }) {
  return (
    <div className={styles.metric}>
      <dt>{label}</dt>
      <dd className={styles[tone]}>{countFormat.format(value)}</dd>
    </div>
  );
}

function CheckList({ checks }: { checks: CheckResult[] }) {
  return (
    <ul className={styles.checkList}>
      {checks.map(({ check, reason }) => (
        <li key={check}>
          <code translate="no">{check}</code><span>{reason || "No reason provided."}</span>
        </li>
      ))}
    </ul>
  );
}

function Answer({ variant, result, showTiming }: { variant: "A" | "B"; result: PromptResult; showTiming: boolean }) {
  const error = result.pass === null;
  const failed = result.checks.filter((check) => !check.pass);
  const passed = result.checks.filter((check) => check.pass);
  const label = variant === "A" ? "Baseline" : "Revision";

  return (
    <div className={styles.answer}>
      <header className={styles.answerHeader}>
        <h4><span className={styles.variant}>{variant}</span>{label}</h4>
        <Status tone={error ? "warn" : result.pass ? "good" : "bad"}>
          {error ? "Model error" : result.pass ? "Rules passed" : "Rules failed"}
        </Status>
        {showTiming ? <span className={styles.timing}>{seconds(result.latencyMs)}</span> : null}
      </header>
      {error ? (
        <p className={styles.answerProblem}>{result.error || "No answer was returned."} No rule checks ran.</p>
      ) : (
        <>
          {result.output.trim() ? (
            <pre translate="no" className={styles.output}>{result.output}</pre>
          ) : (
            <p className={styles.noOutput}>The model returned an empty answer.</p>
          )}
          {failed.length > 0 ? (
            <div className={`${styles.failedChecks} ${styles.bad}`}>
              <p>Failed Checks</p>
              <CheckList checks={failed} />
            </div>
          ) : null}
          {passed.length > 0 ? (
            <details className={styles.passedChecks}>
              <summary aria-label={`Passed Checks for ${label} (${passed.length})`}>
                Passed Checks ({countFormat.format(passed.length)})
              </summary>
              <CheckList checks={passed} />
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

function JudgeComparison({ result }: { result?: JudgeResult }) {
  return (
    <div className={styles.judgeComparison}>
      <div className={styles.judgeHeader}>
        <h4>Semantic Judge</h4>
        {result?.status === "scored" ? (
          <Status tone={result.regressed ? "bad" : "neutral"}>
            {result.regressed ? "Judge regression" : "No judge regression"}
          </Status>
        ) : (
          <Status tone={result?.status === "error" ? "warn" : "neutral"}>
            {result?.status === "error" ? "Judge error" : result ? "Judge skipped" : "Judge not evaluated"}
          </Status>
        )}
      </div>
      {result?.status === "scored" ? (
        <div className={styles.pair}>
          {(["a", "b"] as const).map((variant) => (
            <div key={variant} className={styles.judgment}>
              <h5>{variant === "a" ? "A · Baseline" : "B · Revision"}</h5>
              <Status tone={result[variant].pass ? "good" : "bad"}>
                {result[variant].pass ? "Judge passed" : "Judge failed"}
              </Status>
              <p>{result[variant].reason || "No reason provided."}</p>
            </div>
          ))}
        </div>
      ) : result ? (
        <p>{result.status === "error" ? judgeErrors[result.code] : skipReasons[result.reason]}</p>
      ) : null}
    </div>
  );
}

function Comparison({ entry, example, showJudge }: { entry: ReportEntry; example: boolean; showJudge: boolean }) {
  const { row, ruleRegression, judgeRegression } = entry;
  const modelError = row.a.pass === null || row.b.pass === null;
  const improved = row.a.pass === false && row.b.pass === true;
  const rowId = useId();

  return (
    <li>
      <article
        aria-labelledby={rowId}
        className={`${styles.comparison} ${ruleRegression || judgeRegression ? styles.regression : ""}`}
      >
        <header className={styles.rowHeader}>
          <div>
            <h3 id={rowId} translate="no">{row.caseId}</h3>
            <code className={styles.model} translate="no">{row.model}</code>
          </div>
          <div className={styles.rowStatuses}>
            <Status tone={ruleRegression ? "bad" : modelError ? "warn" : improved ? "good" : "neutral"}>
              {ruleRegression ? "Rule regression" : modelError ? "Rule comparison unavailable" :
                improved ? "Rule improvement" : "No rule regression"}
            </Status>
            {modelError ? <Status tone="warn">Model error</Status> : null}
            {judgeRegression ? <Status tone="bad">Judge regression</Status> : null}
            {row.judge?.status === "error" ? <Status tone="warn">Judge error</Status> : null}
          </div>
        </header>
        <div className={styles.pair}>
          <Answer variant="A" result={row.a} showTiming={!example} />
          <Answer variant="B" result={row.b} showTiming={!example} />
        </div>
        {showJudge ? <JudgeComparison result={row.judge} /> : null}
      </article>
    </li>
  );
}

export default function RegressionReport({ data, source }: Props) {
  const [selection, setSelection] = useState<{ data: RunResponse; source: Props["source"]; filter: ReportFilter }>();
  const allButton = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const filter = selection?.data === data && selection.source === source ? selection.filter : "all";
  const { rowsByFilter, counts, ruleSummary, perModel } = buildReportView(data.rows);
  const { evaluatedPairs, unavailablePairs, topFailedCheck } = ruleSummary;
  const ruleVerdict = counts.ruleRegressions === 0 ? "No rule regressions" :
    `${countFormat.format(counts.ruleRegressions)} rule ${counts.ruleRegressions === 1 ? "regression" : "regressions"}`;
  const headline = evaluatedPairs > 0
    ? `${ruleVerdict} across ${countFormat.format(evaluatedPairs)} evaluated ${evaluatedPairs === 1 ? "pair" : "pairs"}.`
    : unavailablePairs > 0 ? "No pairs could be evaluated for rule regressions." : "No pairs to evaluate.";
  const example = source === "example";
  const showJudge = data.judge !== undefined || counts.judgeScored + counts.judgeSkipped + counts.judgeErrors > 0;
  const visible = rowsByFilter[filter];
  const total = countFormat.format(data.rows.length);
  const empty = data.rows.length === 0 ? "This report has no comparisons to show." :
    filter === "regressions" ? "No rule or judge regressions in this report." :
      "No model or judge errors in this report.";

  return (
    <section className={styles.report} aria-labelledby={headingId}>
      <header className={styles.reportHeader}>
        <div>
          <p className={styles.eyebrow}>{example ? "Example Report · Sample Data" : "Run Report"}</p>
          <h2 id={headingId}>{example ? "Example Results" : "Comparison Results"}</h2>
          <p className={styles.suiteName}>{data.suiteName}</p>
        </div>
        {example ? <p className={styles.sourceNote}>Illustrative results. No model or judge calls were made.</p> : (
          <p className={styles.sourceNote}>
            {countFormat.format(data.totalCalls)} model call{data.totalCalls === 1 ? "" : "s"} attempted · {seconds(data.durationMs)}
          </p>
        )}
        <div className={styles.ruleSummary}>
          <p>
            <strong>{headline}</strong>
            {topFailedCheck ? (
              <> Most frequent failed check: <code translate="no">{topFailedCheck.check}</code> ({pairCount(topFailedCheck.pairs)}).</>
            ) : null}
          </p>
          {unavailablePairs > 0 ? (
            <p className={styles.unavailable}>{pairCount(unavailablePairs)} unavailable due to model errors.</p>
          ) : null}
        </div>
      </header>

      <dl className={styles.metrics}>
        <Metric label="Case–Model Rows" value={data.rows.length} />
        <Metric label="Rule Regressions" value={counts.ruleRegressions} tone={counts.ruleRegressions ? "bad" : "neutral"} />
        <Metric label="Model Call Errors" value={counts.modelErrors} tone={counts.modelErrors ? "warn" : "neutral"} />
      </dl>
      <p className={styles.explainer}>
        A rule regression means the baseline passed its checks and the revision failed. Model errors are not rule failures.
      </p>

      {perModel.length > 0 ? (
        <div className={styles.perModel}>
          <div>
            <h3>Per-Model Summary</h3>
            <p>Regressions and model errors per model, worst model first.</p>
          </div>
          <ul className={styles.perModelList}>
            {perModel.map(({ model, regressions, errors }) => (
              <li key={model}>
                <code className={styles.model} translate="no">{model}</code>
                <Status tone={regressions > 0 ? "bad" : "neutral"}>
                  {`${countFormat.format(regressions)} ${regressions === 1 ? "regression" : "regressions"}`}
                </Status>
                <Status tone={errors > 0 ? "warn" : "neutral"}>
                  {`${countFormat.format(errors)} ${errors === 1 ? "error" : "errors"}`}
                </Status>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {showJudge ? (
        <div className={styles.judgeSummary}>
          <div>
            <h3>Semantic Judge</h3>
            <p>Reported separately from rule checks.</p>
            {data.judge ? (
              <>
                <code className={styles.model} translate="no">{data.judge.model}</code>
                {!example ? (
                  <p>{countFormat.format(data.judge.attemptedCalls)} judge call{data.judge.attemptedCalls === 1 ? "" : "s"} attempted · {seconds(data.judge.durationMs)}</p>
                ) : null}
              </>
            ) : null}
          </div>
          <dl className={styles.judgeMetrics}>
            <Metric label="Judge Regressions" value={counts.judgeRegressions} tone={counts.judgeRegressions ? "bad" : "neutral"} />
            <Metric label="Scored" value={counts.judgeScored} />
            <Metric label="Skipped" value={counts.judgeSkipped} />
            <Metric label="Judge Errors" value={counts.judgeErrors} tone={counts.judgeErrors ? "warn" : "neutral"} />
          </dl>
        </div>
      ) : null}

      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="Filter comparison rows">
          {filters.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              ref={key === "all" ? allButton : undefined}
              aria-pressed={filter === key}
              onClick={() => setSelection({ data, source, filter: key })}
            >
              {label}<span aria-hidden="true">{countFormat.format(rowsByFilter[key].length)}</span>
            </button>
          ))}
        </div>
        <p className={styles.showing} role="status">
          Showing {countFormat.format(visible.length)} of {total} {data.rows.length === 1 ? "row" : "rows"}
        </p>
      </div>

      {visible.length ? (
        <ol className={styles.comparisons} role="list">
          {visible.map((entry) => (
            <Comparison
              key={JSON.stringify([entry.row.caseId, entry.row.model])}
              entry={entry}
              example={example}
              showJudge={showJudge}
            />
          ))}
        </ol>
      ) : (
        <div className={styles.empty}>
          <p>{empty}</p>
          {filter !== "all" && data.rows.length > 0 ? (
            <button type="button" onClick={() => {
              setSelection({ data, source, filter: "all" });
              allButton.current?.focus();
            }}>Show All Rows</button>
          ) : null}
        </div>
      )}
    </section>
  );
}
