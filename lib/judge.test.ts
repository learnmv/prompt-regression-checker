import { NoObjectGeneratedError, NoOutputGeneratedError } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { judgePair } from "./judge";
import type { RunRow, TestCase } from "./types";

const generateText = vi.hoisted(() => vi.fn<(call: {
  prompt: string;
  system: string;
  abortSignal: AbortSignal;
}) => Promise<{ output?: unknown; finishReason?: string }>>());
vi.mock("ai", async (importOriginal) => ({ ...await importOriginal<typeof import("ai")>(), generateText }));

const ticket: TestCase = {
  id: "case",
  input: "I was charged twice. Please refund the duplicate today.",
  expect: "Refund the duplicate charge today; high urgency.",
  checks: ["valid_json"],
};
const row: RunRow = {
  caseId: "case",
  model: "openai/gpt-4o-mini",
  a: { pass: true, output: "{}", latencyMs: 0, checks: [] },
  b: { pass: false, output: "Please refund the duplicate charge today.", latencyMs: 0, checks: [] },
  regressed: true,
};
const pass = { pass: true, reason: "Describes the duplicate charge." };
const fail = { pass: false, reason: "Misses the refund request." };
const valid = { referenceSufficient: true, first: pass, second: fail };

beforeEach(() => {
  vi.spyOn(performance, "now").mockReturnValue(0);
  generateText.mockReset().mockResolvedValue({ output: valid });
});
afterEach(() => vi.restoreAllMocks());

describe("judgePair", () => {
  it.each([
    [true, false, true],
    [true, true, false],
    [false, true, false],
    [false, false, false],
  ])("sets judged regression only for A=%s and B=%s", async (a, b, regressed) => {
    generateText.mockResolvedValue({ output: {
      referenceSufficient: true,
      first: { ...pass, pass: a },
      second: { ...fail, pass: b },
    } });
    expect(await judgePair(row, ticket, 0, 53_000)).toMatchObject({ status: "scored", regressed });
  });

  it("evaluates the returned empty string instead of treating it as a Gateway error", async () => {
    const answer = { pass: false, output: "", latencyMs: 0, checks: [] };
    expect(await judgePair({ ...row, b: answer }, ticket, 0, 53_000)).toMatchObject({
      status: "scored", b: { pass: false },
    });
    expect(JSON.parse(generateText.mock.calls[0][0].prompt).second).toBe("");
  });

  it("skips without a call when a variant is missing or the reference is blank", async () => {
    const missing: RunRow = { ...row, b: { pass: null, checks: [], error: "Model call failed", latencyMs: 0 } };
    expect(await judgePair(missing, ticket, 0, 53_000)).toEqual({ status: "skipped", reason: "missing_variant" });
    expect(await judgePair(row, { ...ticket, expect: " \n " }, 0, 53_000)).toEqual({ status: "skipped", reason: "missing_expect" });
    expect(generateText).not.toHaveBeenCalled();
  });

  it("enforces the serialized byte limit without truncating candidates", async () => {
    const a = { pass: true, output: "€".repeat(5_462), latencyMs: 0, checks: [] };
    expect(await judgePair({ ...row, a }, ticket, 0, 53_000)).toEqual({ status: "skipped", reason: "input_limit" });
    expect(generateText).not.toHaveBeenCalled();
  });

  it("requires at least two seconds and clips the judge timeout to the deadline", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    expect(await judgePair(row, ticket, 0, 1_999)).toEqual({ status: "skipped", reason: "deadline" });
    expect(generateText).not.toHaveBeenCalled();
    expect(await judgePair(row, ticket, 0, 2_000)).toMatchObject({ status: "scored" });
    expect(timeout.mock.calls).toEqual([[2_000]]);
  });

  it("keeps the inconclusive reference distinct from errors and scores", async () => {
    generateText.mockResolvedValue({ output: { referenceSufficient: false, first: null, second: null } });
    expect(await judgePair(row, ticket, 0, 53_000)).toEqual({ status: "skipped", reason: "inconclusive_reference" });
    expect(generateText).toHaveBeenCalledOnce();
  });

  it.each([
    undefined, { ...valid, referenceSufficient: false }, { ...valid, second: null },
    { ...valid, second: { ...fail, reason: "  " } }, { ...valid, second: { ...fail, reason: "not\nsingle line" } },
    { ...valid, second: { ...fail, reason: "x".repeat(201) } }, { ...valid, second: { ...fail, pass: "true" } },
  ])("rejects invalid verdict data: %j", async (output) => {
    generateText.mockResolvedValue({ output });
    expect(await judgePair(row, ticket, 0, 53_000)).toEqual({ status: "error", code: "invalid_output" });
  });

  it.each(["length", "content-filter"])("rejects incomplete structured responses: %s", async (finishReason) => {
    generateText.mockResolvedValue({ output: valid, finishReason });
    expect(await judgePair(row, ticket, 0, 53_000)).toEqual({ status: "error", code: "invalid_output" });
  });

  it("handles the SDK throwing while generating or accessing structured output", async () => {
    generateText.mockRejectedValueOnce(new NoObjectGeneratedError({
      message: "private provider details",
      response: { id: "mock-response", timestamp: new Date(0), modelId: "mock-judge" },
      usage: {
        inputTokens: 0, outputTokens: 0, totalTokens: 0,
        inputTokenDetails: { noCacheTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        outputTokenDetails: { textTokens: 0, reasoningTokens: 0 },
      },
      finishReason: "stop",
    }));
    expect(await judgePair(row, ticket, 0, 53_000)).toEqual({ status: "error", code: "invalid_output" });
    generateText.mockResolvedValueOnce({
      get output(): unknown { throw new NoOutputGeneratedError({ message: "private payload detail" }); },
    });
    expect(await judgePair(row, ticket, 0, 53_000)).toEqual({ status: "error", code: "invalid_output" });
  });

  it("maps rejection after a timer abort to timeout and other rejection to Gateway error", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(controller.signal);
    generateText.mockImplementationOnce(async () => {
      controller.abort();
      throw new Error("private provider timeout");
    }).mockRejectedValueOnce(new Error("private failure"));
    expect(await judgePair(row, ticket, 0, 53_000)).toEqual({ status: "error", code: "timeout" });
    expect(await judgePair(row, ticket, 0, 53_000)).toEqual({ status: "error", code: "gateway_error" });
  });
});
