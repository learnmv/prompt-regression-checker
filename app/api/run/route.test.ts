import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "../../../data/suite.json";
import type { RunResponse } from "../../../lib/types";
import { POST } from "./route";

type Call = {
  model: string;
  system: string;
  prompt: string;
  maxOutputTokens: number;
  maxRetries: number;
  abortSignal: AbortSignal;
};

const generateText = vi.hoisted(() => vi.fn<(call: Call) => Promise<{ text: string }>>());
vi.mock("ai", () => ({ generateText }));

const url = "http://localhost/api/run";
const headers = { "Content-Type": "application/json; charset=utf-8" };
const suite = { ...sample, models: sample.models.slice(0, 1), cases: sample.cases.slice(0, 1) };
const good = '{"summary":"Duplicate charge","urgency":"high"}';
const bad = "The customer reports a duplicate charge.";

function post(body: unknown) {
  return POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
}

beforeEach(() => {
  generateText.mockReset().mockResolvedValue({ text: good });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/run", () => {
  it("starts the exact 20 sample calls in parallel and keeps suite order", async () => {
    let now = 100;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const complete: Array<() => void> = [];
    generateText.mockImplementation(() => new Promise((resolve) => {
      complete.push(() => resolve({ text: '{"summary":"Charge login delay export refund","urgency":"low"}' }));
    }));

    const pending = post(sample);
    await vi.waitFor(() => expect(generateText).toHaveBeenCalledTimes(20));
    expect(sample.promptA).toBe('Summarize the support ticket in at most 2 sentences. Reply ONLY as JSON: {"summary": string, "urgency": "low"|"med"|"high"}');
    expect(sample.promptB).toBe("Summarize the support ticket briefly and mention how urgent it is.");
    const pairs = sample.cases.flatMap(({ id, input }) => sample.models.map((model) => ({ id, input, model })));
    expect(generateText.mock.calls.map(([call]) => call)).toEqual(pairs.flatMap(({ input, model }) =>
      [sample.promptA, sample.promptB].map((system) => ({
        model, system, prompt: input, maxOutputTokens: 256, maxRetries: 0, abortSignal: expect.any(AbortSignal),
      })),
    ));
    expect(timeout.mock.calls).toEqual(Array.from({ length: 20 }, () => [45_000]));

    now = 125;
    complete.reverse().forEach((resolve) => resolve());
    const response = await pending;
    const result: RunResponse = await response.json();
    expect(response.status).toBe(200);
    expect(result).toMatchObject({ suiteName: sample.name, totalCalls: 20, failedCalls: 0, regressions: 0, durationMs: 25 });
    expect(result.rows.map(({ caseId, model }) => ({ id: caseId, model }))).toEqual(pairs.map(({ id, model }) => ({ id, model })));
    for (const { a, b, regressed } of result.rows) {
      expect([a.pass, b.pass, regressed, a.latencyMs, b.latencyMs]).toEqual([true, true, false, 25, 25]);
    }
  });

  it.each([
    [good, bad, true, false, true],
    [bad, good, false, true, false],
    [bad, bad, false, false, false],
    [good, good, true, true, false],
  ])("scores A and B independently (A=%s, B=%s)", async (a, b, aPass, bPass, regression) => {
    generateText.mockResolvedValueOnce({ text: a }).mockResolvedValueOnce({ text: b });
    const response = await post(suite);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      failedCalls: 0,
      regressions: Number(regression),
      rows: [{ a: { pass: aPass, output: a }, b: { pass: bPass, output: b }, regressed: regression }],
    });
  });

  it("marks B errors as not evaluated, not as regressions", async () => {
    generateText.mockResolvedValueOnce({ text: good }).mockRejectedValueOnce(new Error("private provider detail"));
    const response = await post(suite);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ totalCalls: 2, failedCalls: 1, regressions: 0, rows: [
      { a: { pass: true }, b: { pass: null, checks: [], error: "Model call failed" }, regressed: false },
    ] });
    expect(JSON.stringify(body)).not.toContain("private provider detail");
    expect(body.rows[0].b).not.toHaveProperty("output");
  });

  it("rejects an unsupported model before any call", async () => {
    const response = await post({ ...suite, models: ["unsupported/model"] });
    expect(response.status).toBe(400);
    expect(generateText).not.toHaveBeenCalled();
    expect(JSON.stringify(await response.json())).not.toContain("unsupported/model");
  });

  it("returns a readable all-error batch including a timeout", async () => {
    const timedOut = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(timedOut.signal);
    generateText.mockImplementationOnce(async () => {
      timedOut.abort();
      throw new Error("private timeout detail");
    }).mockRejectedValueOnce(new Error("private provider detail"));
    const response = await post(suite);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      totalCalls: 2, failedCalls: 2, regressions: 0,
      rows: [{
        a: { pass: null, checks: [], error: "Model call timed out" },
        b: { pass: null, checks: [], error: "Model call failed" },
        regressed: false,
      }],
    });
  });

  it.each([
    ["duplicate models", { models: [suite.models[0], suite.models[0]] }, "models"],
    ["empty model list", { models: [] }, "models"],
    ["duplicate case IDs", { cases: [suite.cases[0], suite.cases[0]] }, "cases"],
    ["six cases", { cases: [...sample.cases, { ...sample.cases[0], id: "extra" }] }, "cases"],
    ["long prompt", { promptB: "x".repeat(1_001) }, "promptB"],
    ["blank prompt", { promptA: " \t " }, "promptA"],
    ["blank judge", { judge: "  " }, "judge"],
    ["long name", { name: "x".repeat(121) }, "name"],
    ["missing expect", { cases: [{ ...suite.cases[0], expect: undefined }] }, "cases.0.expect"],
    ["long input", { cases: [{ ...suite.cases[0], input: "x".repeat(2_001) }] }, "cases.0.input"],
    ["empty rules", { cases: [{ ...suite.cases[0], checks: [] }] }, "cases.0.checks"],
    ["duplicate rules", { cases: [{ ...suite.cases[0], checks: ["valid_json", "valid_json"] }] }, "cases.0.checks"],
    ["unknown or malformed rules", { cases: [{ ...suite.cases[0], checks: ["valid_json:"] }] }, "cases.0.checks.0"],
  ])("rejects %s without calling a model", async (_label, fields, path) => {
    const response = await post({ ...suite, ...fields });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issues: expect.arrayContaining([expect.objectContaining({ path })]) });
    expect(generateText).not.toHaveBeenCalled();
  });

  it("preserves input whitespace and accepts an empty expect", async () => {
    const input = " \tTwo charges.\n";
    const promptA = "  Original system prompt.\n";
    const response = await post({ ...suite, promptA, cases: [{ ...suite.cases[0], input, expect: "" }] });
    expect(response.status).toBe(200);
    expect(generateText.mock.calls[0][0]).toMatchObject({ prompt: input, system: promptA });
  });

  it.each([
    ["bad JSON", headers, "{private invalid detail", 400],
    ["missing JSON header", {}, JSON.stringify(suite), 415],
    ["different media type", { "Content-Type": "text/plain" }, JSON.stringify(suite), 415],
  ])("rejects %s before generation", async (_label, requestHeaders, body, status) => {
    const response = await POST(new Request(url, { method: "POST", headers: requestHeaders, body }));
    expect(response.status).toBe(status);
    expect(await response.text()).not.toContain("private invalid detail");
    expect(generateText).not.toHaveBeenCalled();
  });

  it.each([false, true])("rejects overflow while reading the body (understated header: %s)", async (understated) => {
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(16_384).fill(0xff));
        controller.enqueue(new TextEncoder().encode("é".repeat(8_193)));
      },
      cancel,
    });
    const request = new Request(url, {
      method: "POST",
      headers: { ...headers, ...(understated ? { "Content-Length": "1" } : {}) },
      body,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    const response = await POST(request);
    expect(response.status).toBe(413);
    expect(cancel).toHaveBeenCalledOnce();
    expect(generateText).not.toHaveBeenCalled();
  });

  it("accepts valid JSON at exactly 32 KiB with UTF-8 split across chunks", async () => {
    const encoder = new TextEncoder();
    const prefix = encoder.encode('{"discard":"é');
    const suffix = encoder.encode(`",${JSON.stringify(suite).slice(1)}`);
    const padding = encoder.encode(" ".repeat(32_768 - prefix.length - suffix.length));
    const body = new ReadableStream({
      start(controller) {
        for (const chunk of [prefix.subarray(0, -1), prefix.subarray(-1), suffix, padding]) controller.enqueue(chunk);
        controller.close();
      },
    });
    const response = await POST(new Request(url, {
      method: "POST", headers, body, duplex: "half",
    } as RequestInit & { duplex: "half" }));
    expect(response.status).toBe(200);
    expect(generateText).toHaveBeenCalledTimes(2);
  });
});
