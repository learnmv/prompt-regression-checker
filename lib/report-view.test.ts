import { describe, expect, it } from "vitest";
import { buildReportView } from "./report-view";
import type { JudgeResult, PromptResult, RunRow } from "./types";

const pass: PromptResult = { pass: true, output: "A", checks: [], latencyMs: 0 };
const fail = { ...pass, pass: false } satisfies PromptResult;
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

function fails(...checks: string[]): PromptResult {
  return { ...fail, checks: checks.map((check) => ({ check, pass: false, reason: "" })) };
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

describe("rule summary", () => {
  it("counts case/model pairs and ranks only failed B checks on actual rule regressions", () => {
    const { counts, ruleSummary } = buildReportView([
      { ...row("shared-id", pass, fails("valid_json", "max_words:60"), judgeError), regressed: false },
      { ...row("shared-id", pass, fails("valid_json")), model: "other-model" },
      { ...row("both-failed", fails("valid_json"), fails("max_words:60")), regressed: true },
      row("judge-only", pass, pass, judgeRegression),
      row("unavailable-a", error, fails("max_words:60")),
      row("unavailable-both", error, error),
    ]);

    expect(counts).toMatchObject({ ruleRegressions: 2, judgeRegressions: 1, modelErrors: 3, judgeErrors: 1 });
    expect(ruleSummary).toEqual({
      evaluatedPairs: 4,
      unavailablePairs: 2,
      topFailedCheck: { check: "valid_json", pairs: 2 },
    });
  });

  it("counts an exact failed ID only once per pair and breaks ties independently of order", () => {
    const input = [
      row("first", pass, fails("valid_json", "valid_json", "must_include:word")),
      row("second", pass, fails("must_include:Word")),
    ];
    for (const rows of [input, [...input].reverse()]) {
      expect(buildReportView(rows).ruleSummary.topFailedCheck).toEqual({ check: "must_include:Word", pairs: 1 });
    }
  });

  it("does not invent a check when a rule regression has no failed-check details", () => {
    const passingCheck = { check: "valid_json", pass: true, reason: "parsed as JSON" };
    const { counts, ruleSummary } = buildReportView([
      row("no-checks", pass, fail),
      row("no-failed-checks", pass, { ...fail, checks: [passingCheck] }),
    ]);
    expect(counts.ruleRegressions).toBe(2);
    expect(ruleSummary).toEqual({ evaluatedPairs: 2, unavailablePairs: 0, topFailedCheck: undefined });
  });

  it("distinguishes no regressions on evaluated pairs, all unavailable pairs, and no rows", () => {
    const scenarios = [
      { rows: [row("both-failed", fail, fail)], evaluatedPairs: 1, unavailablePairs: 0 },
      { rows: [row("both-unavailable", error, error)], evaluatedPairs: 0, unavailablePairs: 1 },
      { rows: [], evaluatedPairs: 0, unavailablePairs: 0 },
    ];
    for (const { rows, ...pairCounts } of scenarios) {
      const { counts, ruleSummary } = buildReportView(rows);
      expect(counts.ruleRegressions).toBe(0);
      expect(ruleSummary).toEqual({ ...pairCounts, topFailedCheck: undefined });
    }
  });
});

describe("per-model summary", () => {
  const notEvaluated: PromptResult = { pass: null, checks: [], error: "Not evaluated", latencyMs: 0 };

  function modelRow(model: string, a: PromptResult, b: PromptResult): RunRow {
    return { caseId: "case", model, a, b, regressed: a.pass === true && b.pass === false };
  }

  it("groups regressions and errors per model and sorts worst first with a deterministic tie-break", () => {
    const rows = [
      modelRow("model-e", pass, pass),
      modelRow("model-a", pass, fail),
      modelRow("model-f", error, notEvaluated),
      modelRow("model-b", pass, error),
      modelRow("model-c", notEvaluated, notEvaluated),
      modelRow("model-a", pass, fail),
      modelRow("model-d", error, pass),
      modelRow("model-b", pass, fail),
    ];
    const { perModel, counts } = buildReportView(rows);
    expect(perModel).toEqual([
      { model: "model-a", regressions: 2, errors: 0 },
      { model: "model-b", regressions: 1, errors: 1 },
      { model: "model-c", regressions: 0, errors: 2 },
      { model: "model-f", regressions: 0, errors: 2 },
      { model: "model-d", regressions: 0, errors: 1 },
      { model: "model-e", regressions: 0, errors: 0 },
    ]);
    expect(perModel.reduce((total, entry) => total + entry.regressions, 0)).toBe(counts.ruleRegressions);
    expect(perModel.reduce((total, entry) => total + entry.errors, 0)).toBe(counts.modelErrors);
  });

  it("counts 0, 1, or 2 errors per row and includes Not evaluated", () => {
    const { perModel } = buildReportView([
      modelRow("m", pass, pass),
      modelRow("m", error, pass),
      modelRow("m", notEvaluated, notEvaluated),
    ]);
    expect(perModel).toEqual([{ model: "m", regressions: 0, errors: 3 }]);
  });

  it("returns a single entry for a single-model report", () => {
    const { perModel } = buildReportView([
      modelRow("only", pass, fail),
      modelRow("only", pass, pass),
    ]);
    expect(perModel).toEqual([{ model: "only", regressions: 1, errors: 0 }]);
  });

  it("returns an empty per-model summary for no rows", () => {
    expect(buildReportView([]).perModel).toEqual([]);
  });
});
