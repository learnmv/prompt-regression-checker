import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODEL_CATALOG } from "./models";
import { RUN_DEADLINE_MS, runSuite } from "./run";
import type { PromptResult, RunRow, Suite, TestCase } from "./types";

type Call = {
  model: string;
  system: string;
  prompt: string;
  maxOutputTokens: number;
  maxRetries: number;
  abortSignal: AbortSignal;
  output?: unknown;
};

const generateText = vi.hoisted(() => vi.fn<(call: Call) => Promise<{ text?: string; output?: unknown }>>());
vi.mock("ai", async (importOriginal) => ({ ...await importOriginal<typeof import("ai")>(), generateText }));

const good = '{"summary":"Duplicate charge","urgency":"high"}';
const bad = "The customer reports a duplicate charge.";
const promptA = "Baseline system prompt for the run harness.";
const promptB = "Revision system prompt for the run harness.";
const JUDGE = "openai/gpt-4.1-mini";

function caseAt(id: string): TestCase {
  return { id, input: `Ticket ${id}`, expect: "A JSON summary of the ticket.", checks: ["valid_json"] };
}

function suiteWith(cases: TestCase[], models: Suite["models"]): Suite {
  return { name: "Run harness suite", promptA, promptB, models: [...models], judge: JUDGE, cases };
}

const fiveCases = () => Array.from({ length: 5 }, (_, index) => caseAt(`case-${index}`));
// A deadline computed from the live clock, like the route's started + RUN_DEADLINE_MS.
const farDeadline = () => performance.now() + RUN_DEADLINE_MS;

type FailedPrompt = Extract<PromptResult, { pass: null }>;
const failedVariants = (rows: RunRow[]): FailedPrompt[] =>
  rows.flatMap((row): PromptResult[] => [row.a, row.b]).filter((result): result is FailedPrompt => result.pass === null);

beforeEach(() => {
  generateText.mockReset().mockResolvedValue({ text: good });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runSuite generation", () => {
  it("keeps at most 12 generation calls in flight", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const release: Array<() => void> = [];
    generateText.mockImplementation(() => new Promise((resolve) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      release.push(() => { inFlight -= 1; resolve({ text: good }); });
    }));

    const pending = runSuite(suiteWith(fiveCases(), MODEL_CATALOG.slice(0, 2)), farDeadline(), false);
    await vi.waitFor(() => expect(release).toHaveLength(12));
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(generateText).toHaveBeenCalledTimes(12);

    release.shift()!();
    await vi.waitFor(() => expect(generateText).toHaveBeenCalledTimes(13));
    // Let later queued calls finish on their own, then free the held ones.
    generateText.mockImplementation(async () => ({ text: good }));
    release.splice(0).forEach((releaseOne) => releaseOne());

    const result = await pending;
    expect(maxInFlight).toBe(12);
    expect(result).not.toBeNull();
    expect(result!.rows).toHaveLength(10);
    expect(result).toMatchObject({ totalCalls: 20, failedCalls: 0, regressions: 0 });
  });

  it("runs a full ten-model, five-case suite as 100 dispatched calls with the production caps", async () => {
    const cases = fiveCases();
    const result = await runSuite(suiteWith(cases, [...MODEL_CATALOG]), farDeadline(), false);
    expect(result).toMatchObject({ totalCalls: 100, failedCalls: 0, regressions: 0 });
    expect(result!.rows).toHaveLength(50);
    expect(generateText).toHaveBeenCalledTimes(100);
    expect(result!.rows.map(({ caseId, model }) => [caseId, model])).toEqual(
      cases.flatMap((testCase) => MODEL_CATALOG.map((model) => [testCase.id, model])),
    );
    expect(generateText.mock.calls.map(([call]) => [call.model, call.system, call.prompt])).toEqual(
      cases.flatMap((testCase) => MODEL_CATALOG.flatMap((model) => [
        [model, promptA, testCase.input],
        [model, promptB, testCase.input],
      ])),
    );
    for (const [call] of generateText.mock.calls) {
      expect(call).toMatchObject({ maxOutputTokens: 256, maxRetries: 0 });
    }
  });
});

describe("runSuite deadline", () => {
  it("never dispatches a queued call once the deadline has passed and reports it as Not evaluated", async () => {
    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const release: Array<() => void> = [];
    generateText.mockImplementation(() => new Promise((resolve) => {
      release.push(() => resolve({ text: good }));
    }));

    const pending = runSuite(suiteWith(fiveCases(), MODEL_CATALOG.slice(0, 2)), 51_000, false);
    await vi.waitFor(() => expect(release).toHaveLength(12));
    now = 51_000;
    release.splice(0).forEach((releaseOne) => releaseOne());

    const result = await pending;
    expect(generateText).toHaveBeenCalledTimes(12);
    expect(result).toMatchObject({ totalCalls: 12, failedCalls: 8, regressions: 0 });
    const notEvaluated = failedVariants(result!.rows);
    expect(notEvaluated).toHaveLength(8);
    expect(notEvaluated.map((result) => result.error)).toEqual(Array.from({ length: 8 }, () => "Not evaluated"));
    expect(notEvaluated.every((result) => result.latencyMs === 0)).toBe(true);
    expect(result!.rows.filter((row) => row.regressed)).toEqual([]);
  });

  it("reports an in-flight call aborted by the deadline as Not evaluated, not as a regression", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const controllers: AbortController[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    generateText.mockImplementation(({ abortSignal }) => new Promise((_, reject) => {
      abortSignal.addEventListener("abort", () => reject(new Error("This operation was aborted")));
    }));

    const pending = runSuite(suiteWith([caseAt("case-0")], MODEL_CATALOG.slice(0, 1)), 5_000, false);
    await vi.waitFor(() => expect(controllers).toHaveLength(2));
    clock.mockReturnValue(5_000);
    controllers.forEach((controller) => controller.abort());

    const result = await pending;
    expect(result).toMatchObject({
      totalCalls: 2,
      failedCalls: 2,
      regressions: 0,
      rows: [{
        a: { pass: null, error: "Not evaluated" },
        b: { pass: null, error: "Not evaluated" },
        regressed: false,
      }],
    });
  });

  it("reports a 20-second hang as a model timeout, distinct from the shared deadline", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(1_000);
    const controller = new AbortController();
    const timeouts: number[] = [];
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      timeouts.push(ms);
      return controller.signal;
    });
    generateText.mockImplementation(({ abortSignal }) => new Promise((_, reject) => {
      abortSignal.addEventListener("abort", () => reject(new Error("This operation was aborted")));
    }));

    const pending = runSuite(suiteWith([caseAt("case-0")], MODEL_CATALOG.slice(0, 1)), 1_000 + RUN_DEADLINE_MS, false);
    await vi.waitFor(() => expect(timeouts).toEqual([20_000, 20_000]));
    clock.mockReturnValue(21_000);
    controller.abort();

    const result = await pending;
    expect(result).toMatchObject({
      totalCalls: 2,
      failedCalls: 2,
      regressions: 0,
      rows: [{
        a: { pass: null, error: "Model call timed out", latencyMs: 20_000 },
        b: { pass: null, error: "Model call timed out", latencyMs: 20_000 },
        regressed: false,
      }],
    });
  });

  it("returns null without any call when the deadline has elapsed at entry", async () => {
    vi.spyOn(performance, "now").mockReturnValue(50_000);
    const result = await runSuite(suiteWith([caseAt("case-0")], MODEL_CATALOG.slice(0, 1)), 50_000, false);
    expect(result).toBeNull();
    expect(generateText).not.toHaveBeenCalled();
  });
});

describe("runSuite judge cap", () => {
  it("judges at most 10 pairs, rule-regressed rows first, and skips the rest as not_selected", async () => {
    const models = MODEL_CATALOG.slice(0, 3);
    const cases = fiveCases();
    const regressOn = new Set([
      `${cases[0].input}|${models[0]}`,
      `${cases[2].input}|${models[1]}`,
      `${cases[4].input}|${models[2]}`,
    ]);
    const scored = {
      referenceSufficient: true,
      first: { pass: true, reason: "Baseline accepted." },
      second: { pass: true, reason: "Revision accepted." },
    };
    generateText.mockImplementation(({ model, system, prompt }) => {
      if (model === JUDGE) return Promise.resolve({ output: scored });
      const regressed = system === promptB && regressOn.has(`${prompt}|${model}`);
      return Promise.resolve({ text: regressed ? bad : good });
    });

    const result = await runSuite(suiteWith(cases, models), farDeadline(), true);
    expect(result).toMatchObject({
      totalCalls: 30,
      failedCalls: 0,
      regressions: 3,
      judge: {
        model: JUDGE,
        attemptedCalls: 10,
        failedCalls: 0,
        evaluatedRows: 10,
        skippedRows: 5,
        regressions: 0,
      },
    });
    expect(generateText).toHaveBeenCalledTimes(40);
    const judgeCalls = generateText.mock.calls.slice(30).map(([call]) => call);
    expect(judgeCalls.map((call) => JSON.parse(call.prompt).ticket)).toEqual([
      "Ticket case-0", "Ticket case-2", "Ticket case-4",
      "Ticket case-0", "Ticket case-0",
      "Ticket case-1", "Ticket case-1", "Ticket case-1",
      "Ticket case-2", "Ticket case-2",
    ]);
    const notSelected = result!.rows.filter(
      (row) => row.judge?.status === "skipped" && row.judge?.reason === "not_selected",
    );
    expect(notSelected.map((row) => `${row.caseId}|${row.model}`)).toEqual([
      `case-3|${models[0]}`,
      `case-3|${models[1]}`,
      `case-3|${models[2]}`,
      `case-4|${models[0]}`,
      `case-4|${models[1]}`,
    ]);
    expect(result!.rows.filter((row) => row.regressed).map((row) => row.judge?.status)).toEqual([
      "scored", "scored", "scored",
    ]);
  });
});
