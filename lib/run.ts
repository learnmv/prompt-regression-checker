import { generateText } from "ai";
import { mapWithLimit } from "./concurrency";
import { runChecks } from "./checks";
import { judgePair, JUDGE_MODEL } from "./judge";
import type { PromptResult, RunResponse, RunRow, Suite } from "./types";

export const RUN_DEADLINE_MS = 50_000;

const CALL_TIMEOUT_MS = 20_000;
const MAX_CONCURRENT_CALLS = 12;
const MAX_JUDGE_PAIRS = 10;

type CallCount = { dispatched: number };

async function runOne(
  model: string,
  system: string,
  input: string,
  checks: string[],
  deadline: number,
  count: CallCount,
): Promise<PromptResult> {
  const started = performance.now();
  const remaining = deadline - started;
  if (remaining <= 0) {
    // Past the shared deadline: the call is never dispatched, so no SDK
    // invocation happens and totalCalls (dispatched calls) does not count it.
    return { pass: null, checks: [], error: "Not evaluated", latencyMs: 0 };
  }
  count.dispatched += 1;
  const abortSignal = AbortSignal.timeout(Math.min(remaining, CALL_TIMEOUT_MS));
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
      error: performance.now() >= deadline ? "Not evaluated" : abortSignal.aborted ? "Model call timed out" : "Model call failed",
      latencyMs: performance.now() - started,
    };
  }

  const latencyMs = performance.now() - started;
  const { text } = generation;
  const { pass, results } = runChecks(text, checks);
  return { output: text, pass, checks: results, latencyMs };
}

export async function runSuite(suite: Suite, deadline: number, withJudge: boolean): Promise<RunResponse | null> {
  const started = performance.now();
  if (deadline - started <= 0) return null;

  const pairs = suite.cases.flatMap((testCase) => suite.models.map((model) => ({ testCase, model })));
  const tasks = pairs.flatMap(({ testCase, model }) => [
    { testCase, model, variant: "a" as const },
    { testCase, model, variant: "b" as const },
  ]);
  const count: CallCount = { dispatched: 0 };
  const answers = await mapWithLimit(tasks, MAX_CONCURRENT_CALLS, ({ testCase, model, variant }) =>
    runOne(model, variant === "a" ? suite.promptA : suite.promptB, testCase.input, testCase.checks, deadline, count),
  );

  const rows: RunRow[] = pairs.map(({ testCase, model }, index) => {
    const a = answers[index * 2];
    const b = answers[index * 2 + 1];
    return { caseId: testCase.id, model, a, b, regressed: a.pass === true && b.pass === false };
  });

  const response: RunResponse = {
    suiteName: suite.name,
    totalCalls: count.dispatched,
    failedCalls: answers.reduce((n, answer) => n + (answer.pass === null ? 1 : 0), 0),
    regressions: rows.filter((row) => row.regressed).length,
    durationMs: performance.now() - started,
    rows,
  };
  if (!withJudge) return response;

  const judgingStarted = performance.now();
  // Rule-regressed rows are judged first, then the rest, capped at ten pairs:
  // a 10-model run produces up to 50 rows, far more than the deadline can judge.
  const byPriority = [
    ...rows.map((row, index) => ({ row, index })).filter(({ row }) => row.regressed),
    ...rows.map((row, index) => ({ row, index })).filter(({ row }) => !row.regressed),
  ];
  const chosen = byPriority.slice(0, MAX_JUDGE_PAIRS);
  const judgeResults = await Promise.all(chosen.map(({ row, index }) =>
    judgePair(row, pairs[index].testCase, index, deadline),
  ));
  const judgeByIndex = new Map(chosen.map(({ index }, position) => [index, judgeResults[position]]));
  const evaluated = rows.map((_row, index) =>
    judgeByIndex.get(index) ?? ({ status: "skipped", reason: "not_selected" } as const),
  );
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
