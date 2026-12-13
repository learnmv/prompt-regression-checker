import { generateText } from "ai";
import { runChecks } from "./checks";
import type { PromptResult, RunResponse, RunRow, Suite } from "./types";

const CALL_TIMEOUT_MS = 45_000;

function errorMessage(err: unknown): string {
  // Gateway errors carry terminal color codes meant for server logs.
  const message = (err instanceof Error ? err.message : String(err)).replace(/\u001b\[[0-9;]*m/g, "").trim();
  return message.length > 400 ? `${message.slice(0, 400)}...` : message;
}

async function runOne(model: string, system: string, input: string, checks: string[]): Promise<PromptResult> {
  const started = Date.now();
  try {
    const { text } = await generateText({
      model,
      system,
      prompt: input,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    const { pass, results } = runChecks(text, checks);
    return { output: text, pass, checks: results, latencyMs: Date.now() - started };
  } catch (err) {
    return { output: "", pass: false, checks: [], error: errorMessage(err), latencyMs: Date.now() - started };
  }
}

export async function runSuite(suite: Suite): Promise<RunResponse> {
  const started = Date.now();

  const rows: RunRow[] = await Promise.all(
    suite.cases.flatMap((testCase) =>
      suite.models.map(async (model): Promise<RunRow> => {
        const [a, b] = await Promise.all([
          runOne(model, suite.promptA, testCase.input, testCase.checks),
          runOne(model, suite.promptB, testCase.input, testCase.checks),
        ]);
        return { caseId: testCase.id, model, a, b, regressed: a.pass && !b.pass };
      }),
    ),
  );

  return {
    suiteName: suite.name,
    totalCalls: rows.length * 2,
    failedCalls: rows.reduce((n, r) => n + (r.a.error ? 1 : 0) + (r.b.error ? 1 : 0), 0),
    regressions: rows.filter((r) => r.regressed).length,
    durationMs: Date.now() - started,
    rows,
  };
}
