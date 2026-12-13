import type { RunRow } from "./types";

export type ReportFilter = "all" | "regressions" | "errors";

export function buildReportView(rows: readonly RunRow[]) {
  const ruleRegressions = [];
  const judgeRegressions = [];
  const errors = [];
  const remaining = [];
  let modelErrors = 0;
  let judgeErrors = 0;
  let judgeSkipped = 0;
  let judgeScored = 0;
  let judgeRegressionCount = 0;

  for (const row of rows) {
    const modelErrorCount = Number(row.a.pass === null) + Number(row.b.pass === null);
    const ruleRegression = row.a.pass === true && row.b.pass === false;
    const judgeRegression = row.judge?.status === "scored" && row.judge.regressed;
    const judgeError = row.judge?.status === "error";
    const hasError = modelErrorCount > 0 || judgeError;
    const entry = { row, ruleRegression, judgeRegression, hasError };

    modelErrors += modelErrorCount;
    judgeErrors += Number(judgeError);
    judgeSkipped += Number(row.judge?.status === "skipped");
    judgeScored += Number(row.judge?.status === "scored");
    judgeRegressionCount += Number(judgeRegression);

    if (ruleRegression) ruleRegressions.push(entry);
    else if (judgeRegression) judgeRegressions.push(entry);
    else if (hasError) errors.push(entry);
    else remaining.push(entry);
  }

  const regressions = [...ruleRegressions, ...judgeRegressions];
  return {
    rowsByFilter: {
      all: [...regressions, ...errors, ...remaining],
      regressions,
      errors: [...regressions.filter((entry) => entry.hasError), ...errors],
    },
    counts: {
      ruleRegressions: ruleRegressions.length,
      judgeRegressions: judgeRegressionCount,
      modelErrors,
      judgeErrors,
      judgeSkipped,
      judgeScored,
    },
  };
}
