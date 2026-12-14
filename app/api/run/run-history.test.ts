import { afterEach, beforeEach, expect, it, vi } from "vitest";
import support from "../../../data/suites/support.json";
import { POST } from "./route";

const generateText = vi.hoisted(() => vi.fn<(call: unknown) => Promise<{ text?: string }>>());
vi.mock("ai", async (importOriginal) => ({ ...await importOriginal<typeof import("ai")>(), generateText }));

const saveRun = vi.hoisted(() => vi.fn<(report: unknown) => Promise<string | null>>());
vi.mock("../../../lib/db", () => ({ saveRun, getRun: vi.fn() }));

const url = "http://localhost/api/run";
const headers = { "Content-Type": "application/json; charset=utf-8" };
const { name, models, judge, cases } = support;
const suite = {
  name,
  models: models.slice(0, 1),
  judge,
  cases: cases.slice(0, 1),
  promptA: "Baseline for the run-history tests.",
  promptB: "Revision for the run-history tests.",
};

function post(body: unknown) {
  return POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
}

beforeEach(() => {
  vi.stubEnv("ENABLE_RUN_HISTORY", undefined);
  generateText.mockReset().mockResolvedValue({ text: '{"summary":"Duplicate charge","urgency":"high"}' });
  saveRun.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("saves the report and returns runId when history is enabled and the save succeeds", async () => {
  vi.stubEnv("ENABLE_RUN_HISTORY", "1");
  saveRun.mockResolvedValue("2b0a4835-a378-4353-a378-10ea0ce2b5be");
  const response = await post(suite);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.runId).toBe("2b0a4835-a378-4353-a378-10ea0ce2b5be");
  expect(saveRun).toHaveBeenCalledTimes(1);
  const saved = saveRun.mock.calls[0][0] as Record<string, unknown>;
  expect(saved).not.toHaveProperty("promptA");
  expect(saved).not.toHaveProperty("promptB");
  const { runId: _savedRunId, ...report } = body;
  expect(saved).toEqual(report);
});

it("still returns 200 with the report and no runId when the save fails", async () => {
  vi.stubEnv("ENABLE_RUN_HISTORY", "1");
  saveRun.mockResolvedValue(null);
  const response = await post(suite);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).not.toHaveProperty("runId");
  expect(Object.keys(body).sort()).toEqual(["durationMs", "failedCalls", "regressions", "rows", "suiteName", "totalCalls"]);
});

it("never touches the database when history is disabled", async () => {
  const response = await post(suite);
  expect(response.status).toBe(200);
  expect(saveRun).not.toHaveBeenCalled();
  expect(await response.json()).not.toHaveProperty("runId");
});
