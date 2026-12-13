import { describe, expect, it } from "vitest";
import { buildReportView } from "./report-view";
import type { JudgeResult, PromptResult, RunRow } from "./types";

const pass: PromptResult = { pass: true, output: "A", checks: [], latencyMs: 0 };
const fail: PromptResult = { ...pass, pass: false };
const error: PromptResult = { pass: null, checks: [], error: "Model call failed", latencyMs: 0 };
const judgeError = { status: "error", code: "timeout" } satisfies JudgeResult;
const judgeRegression = {
  status: "scored",
  a: { pass: true, reason: "Accepted baseline" },
  b: { pass: false, reason: "Revision changed the decision" },
  regressed: true,
} satisfies JudgeResult;

function row(caseId: string, a: PromptResult, b: PromptResult, judge?: JudgeResult): RunRow {
  return { caseId, model: "test", a, b, regressed: a.pass === true && b.pass === false, judge };
}

describe("buildReportView", () => {
  it("orders rules first, then judge regressions, then errors, then remaining rows without mutating the input", () => {
    const input = [
      row("unchanged", pass, pass),
      row("judge-regression", pass, pass, judgeRegression),
      row("model-error", error, fail, { status: "skipped", reason: "missing_variant" }),
      row("improvement", fail, pass),
      row("rule-regression", pass, fail),
      row("rule-with-judge-error", pass, fail, judgeError),
      row("both-regressions", pass, fail, judgeRegression),
      row("both-model-errors", error, error),
      row("judge-error", pass, pass, judgeError),
      row("both-fail", fail, fail),
    ];
    const { rowsByFilter, counts } = buildReportView(Object.freeze(input));
    const ids = (filter: keyof typeof rowsByFilter) => rowsByFilter[filter].map(({ row }) => row.caseId);

    expect(ids("all")).toEqual([
      "rule-regression", "rule-with-judge-error", "both-regressions", "judge-regression",
      "model-error", "both-model-errors", "judge-error", "unchanged", "improvement", "both-fail",
    ]);
    expect(ids("regressions")).toEqual(["rule-regression", "rule-with-judge-error", "both-regressions", "judge-regression"]);
    expect(ids("errors")).toEqual(["rule-with-judge-error", "model-error", "both-model-errors", "judge-error"]);
    expect(counts).toEqual({
      ruleRegressions: 3,
      judgeRegressions: 2,
      modelErrors: 3,
      judgeErrors: 2,
      judgeSkipped: 1,
      judgeScored: 2,
    });
  });

  it("does not count a skip or a failed model call as a rule regression", () => {
    const { counts, rowsByFilter } = buildReportView([
      row("revision-unavailable", pass, error, { status: "skipped", reason: "missing_variant" }),
      row("judge-skipped", pass, pass, { status: "skipped", reason: "deadline" }),
    ]);

    expect(counts.ruleRegressions).toBe(0);
    expect(counts.judgeErrors).toBe(0);
    expect(rowsByFilter.regressions).toEqual([]);
    expect(rowsByFilter.errors.map(({ row }) => row.caseId)).toEqual(["revision-unavailable"]);
  });

  it("returns empty filters for an empty report", () => {
    const { rowsByFilter, counts } = buildReportView([]);
    expect(rowsByFilter).toEqual({ all: [], regressions: [], errors: [] });
    expect(Object.values(counts)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
