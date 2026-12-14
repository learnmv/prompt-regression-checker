import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODEL_CATALOG } from "./models";
import { runSuite } from "./run";
import type { Suite } from "./types";

const generateText = vi.hoisted(() => vi.fn<(call: { model: string; system: string; prompt: string }) => Promise<{ text?: string; output?: unknown }>>());
vi.mock("ai", async (importOriginal) => ({ ...await importOriginal<typeof import("ai")>(), generateText }));

const good = '{"summary":"Duplicate charge","urgency":"high"}';
const bad = "The customer reports a duplicate charge.";
const scored = {
  referenceSufficient: true,
  first: { pass: true, reason: "Fine." },
  second: { pass: false, reason: "Worse." },
};

function suite(models: string[], cases: number): Suite {
  return {
    name: "Support ticket summarizer",
    promptA: "Baseline.",
    promptB: "Revision.",
    models: models as Suite["models"],
    judge: "openai/gpt-4.1-mini",
    cases: Array.from({ length: cases }, (_, index) => ({
      id: `case-${index}`,
      input: `Ticket ${index}`,
      expect: "A summary.",
      checks: ["valid_json"],
    })),
  };
}

beforeEach(() => {
  generateText.mockReset().mockResolvedValue({ text: good });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runSuite deadline and concurrency", () => {
  it("marks calls that cannot start by the deadline as Not evaluated without dispatching them", async () => {
    let now = 1_000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const gates: Array<() => void> = [];
    generateText.mockImplementation(() => new Promise((resolve) => {
      gates.push(() => resolve({ text: good }));
    }));
    const pending = runSuite(suite([...MODEL_CATALOG].slice(0, 3), 5), 51_000, false);
    await vi.waitFor(() => expect(gates).toHaveLength(12));
    now = 60_000;
    gates.splice(0).forEach((release) => release());
    const result = await pending;
    expect(result).not.toBeNull();
    expect(generateText).toHaveBeenCalledTimes(12);
    expect(result).toMatchObject({ totalCalls: 12, failedCalls: 18, regressions: 0 });
    expect(result!.rows).toHaveLength(15);
    expect(result!.rows.slice(0, 6).every(({ a, b }) => a.pass === true && b.pass === true)).toBe(true);
    expect(result!.rows.slice(6).every(({ a, b }) => a.pass === null && b.pass === null && a.error === "Not evaluated")).toBe(true);
  });

  it("labels a dispatched call that misses the deadline as Not evaluated while the per-call timeout stays a timeout", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValueOnce(1_000).mockReturnValue(10_000);
    generateText.mockImplementation(async () => {
      clock.mockReturnValue(60_000);
      throw new Error("provider detail");
    });
    const result = await runSuite(suite(["openai/gpt-4o-mini"], 1), 51_000, false);
    expect(result).toMatchObject({
      totalCalls: 1,
      failedCalls: 2,
      regressions: 0,
      rows: [{ a: { pass: null, error: "Not evaluated" }, b: { pass: null, error: "Not evaluated" } }],
    });
    expect(generateText).toHaveBeenCalledTimes(1);
  });

  it("labels a call aborted by its own timeout as timed out while the deadline is far", async () => {
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    const timedOut = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(timedOut.signal);
    generateText.mockImplementationOnce(async () => {
      timedOut.abort();
      throw new Error("provider detail");
    }).mockResolvedValueOnce({ text: good });
    const result = await runSuite(suite(["openai/gpt-4o-mini"], 1), 51_000, false);
    expect(result).toMatchObject({
      totalCalls: 2,
      failedCalls: 1,
      regressions: 0,
      rows: [{ a: { pass: null, error: "Model call timed out" }, b: { pass: true } }],
    });
  });

  it("dispatches at most twelve generation calls at once across a full ten-model run", async () => {
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    let inFlight = 0;
    let peak = 0;
    generateText.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      return { text: good };
    });
    const result = await runSuite(suite([...MODEL_CATALOG], 5), 51_000, false);
    expect(peak).toBe(12);
    expect(result).toMatchObject({ totalCalls: 100, failedCalls: 0, regressions: 0 });
    expect(result!.rows).toHaveLength(50);
  });

  it("judges at most ten pairs with rule-regressed rows first and marks the rest not_selected", async () => {
    vi.spyOn(performance, "now").mockReturnValue(1_000);
    generateText.mockImplementation(({ model, system, prompt }) => {
      if (model === "openai/gpt-4.1-mini") return Promise.resolve({ output: scored });
      const revisionFails = system === "Revision." && Number(prompt.slice(-1)) < 2;
      return Promise.resolve({ text: revisionFails ? bad : good });
    });
    const result = await runSuite(suite([...MODEL_CATALOG].slice(0, 3), 5), 51_000, true);
    expect(result).not.toBeNull();
    expect(result!.judge).toMatchObject({
      attemptedCalls: 10,
      evaluatedRows: 10,
      skippedRows: 5,
      failedCalls: 0,
      regressions: 5,
    });
    expect(result!.rows.slice(0, 6).every((row) => row.regressed)).toBe(true);
    expect(result!.rows.slice(0, 10).every((row) => row.judge?.status === "scored")).toBe(true);
    expect(result!.rows.slice(10).map((row) => row.judge)).toEqual(
      Array.from({ length: 5 }, () => ({ status: "skipped", reason: "not_selected" })),
    );
  });
});
