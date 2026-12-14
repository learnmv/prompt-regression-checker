import type { RunRow } from "./types";

export type ReportFilter = "all" | "regressions" | "errors";

export function buildReportView(rows: readonly RunRow[]) {
  const ruleRegressions = [];
  const judgeRegressions = [];
  const errors = [];
  const remaining = [];
  const failedCheckCounts = new Map<string, number>();
  let unavailablePairs = 0;
  let modelErrors = 0;
  let judgeErrors = 0;
  let judgeSkipped = 0;
  let judgeScored = 0;
  let judgeRegressionCount = 0;
  const perModelCounts = new Map<string, { model: string; regressions: number; errors: number }>();

  for (const row of rows) {
    const modelErrorCount = Number(row.a.pass === null) + Number(row.b.pass === null);
    const ruleRegression = row.a.pass === true && row.b.pass === false;
    const judgeRegression = row.judge?.status === "scored" && row.judge.regressed;
    const judgeError = row.judge?.status === "error";
    const hasError = modelErrorCount > 0 || judgeError;
    const entry = { row, ruleRegression, judgeRegression, hasError };

    modelErrors += modelErrorCount;
    const modelEntry = perModelCounts.get(row.model) ?? { model: row.model, regressions: 0, errors: 0 };
    modelEntry.regressions += Number(row.regressed);
    modelEntry.errors += modelErrorCount;
    perModelCounts.set(row.model, modelEntry);
    unavailablePairs += Number(modelErrorCount > 0);
    judgeErrors += Number(judgeError);
    judgeSkipped += Number(row.judge?.status === "skipped");
    judgeScored += Number(row.judge?.status === "scored");
    judgeRegressionCount += Number(judgeRegression);

    if (ruleRegression) {
      ruleRegressions.push(entry);
      const failedChecks = new Set(row.b.checks.filter(({ pass }) => pass === false).map(({ check }) => check));
      for (const check of failedChecks) {
        failedCheckCounts.set(check, (failedCheckCounts.get(check) ?? 0) + 1);
      }
    } else if (judgeRegression) judgeRegressions.push(entry);
    else if (hasError) errors.push(entry);
    else remaining.push(entry);
  }

  const regressions = [...ruleRegressions, ...judgeRegressions];
  let topFailedCheck: { check: string; pairs: number } | undefined;
  for (const [check, pairs] of failedCheckCounts) {
    if (!topFailedCheck || pairs > topFailedCheck.pairs ||
        (pairs === topFailedCheck.pairs && check < topFailedCheck.check)) {
      topFailedCheck = { check, pairs };
    }
  }

  const perModel = [...perModelCounts.values()].sort(
    (a, b) => b.regressions - a.regressions || b.errors - a.errors ||
      (a.model < b.model ? -1 : a.model > b.model ? 1 : 0),
  );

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
    ruleSummary: {
      evaluatedPairs: rows.length - unavailablePairs,
      unavailablePairs,
      topFailedCheck,
    },
    perModel,
  };
}
