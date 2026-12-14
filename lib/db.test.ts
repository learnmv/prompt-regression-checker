import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getRun, parseSavedReport, saveRun } from "./db";
import type { RunResponse } from "./types";

const createClient = vi.hoisted(() => vi.fn<(url: string, key: string, options: { global: { fetch: unknown } }) => unknown>());
vi.mock("@supabase/supabase-js", () => ({ createClient }));

const RUN_ID = "2b0a4835-a378-4353-a378-10ea0ce2b5be";
const secret = "test-secret";

// lib/db memoizes the client per url+key, so every test uses a fresh URL to
// force a fresh createClient call against the reset mock.
let counter = 0;

function insertChain(result: unknown) {
  const single = vi.fn(() => Promise.resolve(result));
  const select = vi.fn(() => ({ single }));
  const insert = vi.fn<(row: unknown) => { select: unknown }>(() => ({ select }));
  const from = vi.fn(() => ({ insert }));
  return { from, insert };
}

function selectChain(result: unknown) {
  const maybeSingle = vi.fn(() => Promise.resolve(result));
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { from, select };
}

const report: RunResponse = {
  suiteName: "Support ticket summarizer",
  totalCalls: 2,
  failedCalls: 0,
  regressions: 1,
  durationMs: 1234.6,
  rows: [{
    caseId: "double-charge",
    model: "openai/gpt-4o-mini",
    a: { output: "{}", pass: true, checks: [], latencyMs: 900 },
    b: { output: "no json", pass: false, checks: [], latencyMs: 800 },
    regressed: true,
  }],
};

beforeEach(() => {
  counter += 1;
  vi.stubEnv("ENABLE_RUN_HISTORY", "1");
  vi.stubEnv("SUPABASE_URL", `https://test-${counter}.supabase.co`);
  vi.stubEnv("SUPABASE_SECRET_KEY", secret);
  createClient.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("returns null without a client when history is disabled", async () => {
  vi.stubEnv("ENABLE_RUN_HISTORY", undefined);
  await expect(saveRun(report)).resolves.toBeNull();
  await expect(getRun(RUN_ID)).resolves.toBeNull();
  expect(createClient).not.toHaveBeenCalled();
});

it("names the missing config variables without their values", async () => {
  vi.stubEnv("SUPABASE_SECRET_KEY", undefined);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await expect(saveRun(report)).resolves.toBeNull();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0][0]).toContain("SUPABASE_SECRET_KEY");
  expect(warn.mock.calls[0][0]).not.toContain("SUPABASE_URL");
  expect(warn.mock.calls[0][0]).not.toContain(secret);
  expect(createClient).not.toHaveBeenCalled();
});

it("saves a stripped report row and returns the database id", async () => {
  const { from, insert } = insertChain({ data: { id: "db-id-1" }, error: null });
  createClient.mockReturnValue({ from });
  const leaking = { ...report, promptA: "leak", promptB: "leak" } as unknown as RunResponse;
  await expect(saveRun(leaking)).resolves.toBe("db-id-1");
  // Stripping works on a copy, so the caller's report is left untouched.
  expect(leaking).toHaveProperty("promptA", "leak");
  expect(leaking).toHaveProperty("promptB", "leak");
  expect(createClient).toHaveBeenCalledTimes(1);
  const [calledUrl, calledKey, options] = createClient.mock.calls[0];
  expect(calledUrl).toBe(`https://test-${counter}.supabase.co`);
  expect(calledKey).toBe(secret);
  expect(typeof options.global.fetch).toBe("function");
  const row = insert.mock.calls[0][0] as Record<string, unknown>;
  expect(row).toEqual({
    suite_name: "Support ticket summarizer",
    models: ["openai/gpt-4o-mini"],
    total_calls: 2,
    failed_calls: 0,
    regressions: 1,
    judged: false,
    duration_ms: 1235,
    report: expect.objectContaining({ suiteName: "Support ticket summarizer" }),
  });
  expect(row.report).not.toHaveProperty("promptA");
  expect(row.report).not.toHaveProperty("promptB");
});

it("derives the judged flag from the judge summary", async () => {
  const { from, insert } = insertChain({ data: { id: "db-id-2" }, error: null });
  createClient.mockReturnValue({ from });
  const judged = {
    ...report,
    judge: { model: "openai/gpt-4.1-mini", attemptedCalls: 1, failedCalls: 0, evaluatedRows: 1, skippedRows: 0, regressions: 0, durationMs: 500 },
  };
  await expect(saveRun(judged)).resolves.toBe("db-id-2");
  expect((insert.mock.calls[0][0] as Record<string, unknown>).judged).toBe(true);
});

it("reuses the memoized client for repeated saves under the same config", async () => {
  const { from, insert } = insertChain({ data: { id: "db-id-4" }, error: null });
  createClient.mockReturnValue({ from });
  await expect(saveRun(report)).resolves.toBe("db-id-4");
  await expect(saveRun(report)).resolves.toBe("db-id-4");
  expect(createClient).toHaveBeenCalledTimes(1);
  expect(insert).toHaveBeenCalledTimes(2);
});

it("forwards each request through a custom fetch with a fresh 3s abort signal", async () => {
  const { from } = insertChain({ data: { id: "db-id-5" }, error: null });
  createClient.mockReturnValue({ from });
  await expect(saveRun(report)).resolves.toBe("db-id-5");
  const options = createClient.mock.calls[0][2];
  const customFetch = options.global.fetch as (input: unknown, init?: unknown) => Promise<unknown>;
  const realFetch = vi.fn((_input: unknown, _init?: unknown) => new Promise(() => {}));
  vi.stubGlobal("fetch", realFetch);
  void customFetch("https://test.supabase.co/rest/v1/runs", { method: "POST", body: "{}" });
  void customFetch("https://test.supabase.co/rest/v1/runs", { method: "POST", body: "{}" });
  expect(realFetch).toHaveBeenCalledTimes(2);
  const [calledUrl, calledInit] = realFetch.mock.calls[0];
  expect(calledUrl).toBe("https://test.supabase.co/rest/v1/runs");
  const first = calledInit as { method?: string; body?: string; signal?: AbortSignal };
  expect(first.method).toBe("POST");
  expect(first.body).toBe("{}");
  expect(first.signal).toBeInstanceOf(AbortSignal);
  expect(first.signal?.aborted).toBe(false);
  const second = realFetch.mock.calls[1][1] as { signal?: AbortSignal };
  expect(second.signal).not.toBe(first.signal);
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(first.signal?.aborted).toBe(false);
});

it("treats a resolved supabase error payload as a failed save", async () => {
  const { from } = insertChain({ data: null, error: { message: "FetchError: network down" } });
  createClient.mockReturnValue({ from });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(saveRun(report)).resolves.toBeNull();
  expect(error).toHaveBeenCalledTimes(1);
  expect(String(error.mock.calls[0][1])).toContain("FetchError: network down");
  expect(String(error.mock.calls[0][1])).not.toContain(secret);
});

it("gives up on a hanging insert within the timeout", async () => {
  vi.useFakeTimers();
  try {
    const single = vi.fn(() => new Promise<never>(() => {}));
    const select = vi.fn(() => ({ single }));
    const insert = vi.fn(() => ({ select }));
    createClient.mockReturnValue({ from: vi.fn(() => ({ insert })) });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const pending = saveRun(report);
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(pending).resolves.toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0][1])).toContain("timed out");
  } finally {
    vi.useRealTimers();
  }
});

it("loads a saved run by id", async () => {
  const row = { id: "db-id-3", created_at: "2026-12-14T00:00:00.000Z", report: { suiteName: "Support ticket summarizer" } };
  const { from, select } = selectChain({ data: row, error: null });
  createClient.mockReturnValue({ from });
  await expect(getRun(RUN_ID)).resolves.toEqual({
    id: "db-id-3",
    createdAt: "2026-12-14T00:00:00.000Z",
    report: row.report,
  });
  expect(from).toHaveBeenCalledWith("runs");
  expect(select).toHaveBeenCalledWith("id, created_at, report");
});

it("returns null for a missing row", async () => {
  createClient.mockReturnValue({ from: selectChain({ data: null, error: null }).from });
  await expect(getRun(RUN_ID)).resolves.toBeNull();
});

it("logs and returns null when the load fails", async () => {
  createClient.mockReturnValue({ from: selectChain({ data: null, error: { message: "FetchError: aborted" } }).from });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(getRun(RUN_ID)).resolves.toBeNull();
  expect(error).toHaveBeenCalledTimes(1);
});

it("rejects a non-UUID id before any query", async () => {
  const from = vi.fn();
  createClient.mockReturnValue({ from });
  await expect(getRun("not-a-uuid")).resolves.toBeNull();
  expect(from).not.toHaveBeenCalled();
});

it("accepts a valid stored report and rejects corrupt ones", () => {
  expect(parseSavedReport(report)).toBe(report);
  expect(parseSavedReport({ ...report, rows: [] })).not.toBeNull();
  expect(parseSavedReport({ ...report, judge: { model: "openai/gpt-4.1-mini" } })).not.toBeNull();
  expect(parseSavedReport({ ...report, totalCalls: "2" })).toBeNull();
  expect(parseSavedReport({ ...report, rows: [{ ...report.rows[0], judge: { status: "weird" } }] })).toBeNull();
  expect(parseSavedReport(null)).toBeNull();
});
