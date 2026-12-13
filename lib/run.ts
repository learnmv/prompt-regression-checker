import { generateText } from "ai";
import { runChecks } from "./checks";
import { judgePair, JUDGE_MODEL } from "./judge";
import type { PromptResult, RunResponse, RunRow, Suite } from "./types";

const CALL_TIMEOUT_MS = 45_000;

async function runOne(model: string, system: string, input: string, checks: string[], sharedSignal?: AbortSignal): Promise<PromptResult> {
  const started = performance.now();
  const abortSignal = sharedSignal ?? AbortSignal.timeout(CALL_TIMEOUT_MS);
  let generation;
  try {
    generation = await generateText({
      model,
      system,
      prompt: input,
      maxOutputTokens: 256,
      maxRetries: 0,
      abortSignal,
    });
  } catch {
    return {
      pass: null,
      checks: [],
      error: abortSignal.aborted ? "Model call timed out" : "Model call failed",
      latencyMs: performance.now() - started,
    };
  }

  const latencyMs = performance.now() - started;
  const { text } = generation;
  const { pass, results } = runChecks(text, checks);
  return { output: text, pass, checks: results, latencyMs };
}

export function runSuite(suite: Suite): Promise<RunResponse>;
export function runSuite(suite: Suite, judgeDeadline: number | undefined): Promise<RunResponse | null>;
export async function runSuite(suite: Suite, judgeDeadline?: number): Promise<RunResponse | null> {
  const started = performance.now();
  let generationSignal: AbortSignal | undefined;
  if (judgeDeadline !== undefined) {
    const remaining = Math.floor(judgeDeadline - started);
    if (remaining <= 0) return null;
    generationSignal = AbortSignal.timeout(Math.min(remaining, CALL_TIMEOUT_MS));
  }

  const pairs = suite.cases.flatMap(testCase => suite.models.map(model => ({ testCase, model })));
  const rows = await Promise.all(pairs.map(async ({ testCase, model }): Promise<RunRow> => {
    const [a, b] = await Promise.all([
      runOne(model, suite.promptA, testCase.input, testCase.checks, generationSignal),
      runOne(model, suite.promptB, testCase.input, testCase.checks, generationSignal),
    ]);
    return { caseId: testCase.id, model, a, b, regressed: a.pass === true && b.pass === false };
  }));

  const response: RunResponse = {
    suiteName: suite.name,
    totalCalls: rows.length * 2,
    failedCalls: rows.reduce((n, r) => n + (r.a.pass === null ? 1 : 0) + (r.b.pass === null ? 1 : 0), 0),
    regressions: rows.filter((r) => r.regressed).length,
    durationMs: performance.now() - started,
    rows,
  };
  if (judgeDeadline === undefined) return response;

  const judgingStarted = performance.now();
  const evaluated = await Promise.all(rows.map((row, index) => judgePair(
    row, pairs[index].testCase, index, judgeDeadline,
  )));
  const judge = {
    model: JUDGE_MODEL,
    attemptedCalls: 0,
    failedCalls: 0,
    evaluatedRows: 0,
    skippedRows: 0,
    regressions: 0,
    durationMs: performance.now() - judgingStarted,
  };
  evaluated.forEach(result => {
    if (result.status === "error") judge.failedCalls++;
    if (result.status === "skipped") judge.skippedRows++;
    if (result.status === "scored") {
      judge.evaluatedRows++;
      if (result.regressed) judge.regressions++;
    }
    if (result.status !== "skipped" || result.reason === "inconclusive_reference") judge.attemptedCalls++;
  });
  return { ...response, judge, rows: rows.map((row, index) => ({ ...row, judge: evaluated[index] })) };
}
