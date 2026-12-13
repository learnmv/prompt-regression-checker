import { generateText } from "ai";
import { runChecks } from "./checks";
import type { PromptResult, RunResponse, RunRow, Suite } from "./types";

const CALL_TIMEOUT_MS = 45_000;

async function runOne(model: string, system: string, input: string, checks: string[]): Promise<PromptResult> {
  const started = performance.now();
  const abortSignal = AbortSignal.timeout(CALL_TIMEOUT_MS);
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

export async function runSuite(suite: Suite): Promise<RunResponse> {
  const started = performance.now();

  const rows: RunRow[] = await Promise.all(
    suite.cases.flatMap((testCase) =>
      suite.models.map(async (model): Promise<RunRow> => {
        const [a, b] = await Promise.all([
          runOne(model, suite.promptA, testCase.input, testCase.checks),
          runOne(model, suite.promptB, testCase.input, testCase.checks),
        ]);
        return { caseId: testCase.id, model, a, b, regressed: a.pass === true && b.pass === false };
      }),
    ),
  );

  return {
    suiteName: suite.name,
    totalCalls: rows.length * 2,
    failedCalls: rows.reduce((n, r) => n + (r.a.pass === null ? 1 : 0) + (r.b.pass === null ? 1 : 0), 0),
    regressions: rows.filter((r) => r.regressed).length,
    durationMs: performance.now() - started,
    rows,
  };
}
