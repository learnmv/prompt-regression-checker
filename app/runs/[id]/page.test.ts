import { afterEach, beforeEach, expect, it, vi } from "vitest";
import RegressionReport from "../../../components/RegressionReport";
import SavedRunView from "../../../components/SavedRunView";
import type { RunResponse } from "../../../lib/types";
import RunPage from "./page";

const notFound = vi.hoisted(() => vi.fn(() => {
  throw new Error("not-found-thrown");
}));
vi.mock("next/navigation", () => ({ notFound }));

const { getRun, parseSavedReport } = vi.hoisted(() => ({ getRun: vi.fn(), parseSavedReport: vi.fn() }));
vi.mock("../../../lib/db", () => ({ getRun, parseSavedReport, saveRun: vi.fn() }));

vi.mock("../../../components/RegressionReport", () => ({ default: vi.fn(() => null) }));

const id = "2b0a4835-a378-4353-a378-10ea0ce2b5be";
const createdAt = "2026-12-14T00:04:05.123Z";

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
const run = { id, createdAt, report };

type ElementLike = { $$typeof?: unknown; type: unknown; props?: { children?: unknown } | null };

function findElement(node: unknown, type: unknown): ElementLike | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === "object" && node !== null) {
    const element = node as ElementLike;
    if ("$$typeof" in element && element.type === type) return element;
    return findElement(element.props?.children ?? null, type);
  }
  return null;
}

beforeEach(() => {
  getRun.mockReset().mockResolvedValue(run);
  parseSavedReport.mockReset().mockReturnValue(report);
  notFound.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("renders the header and passes the stored report through", () => {
  const view = SavedRunView({ run });
  const text = JSON.stringify(view);
  expect(text).toContain("Saved report: prompts are not stored.");
  expect(text).toContain("Support ticket summarizer");
  expect(text).toContain("2026-12-14 00:04 UTC");
  const reportElement = findElement(view, RegressionReport);
  expect(reportElement).not.toBeNull();
  expect(reportElement?.props).toEqual({ data: report, source: "run" });
});

it("triggers notFound for an id that is not a UUID", async () => {
  getRun.mockResolvedValue(null);
  await expect(RunPage({ params: Promise.resolve({ id: "not-a-uuid" }) })).rejects.toThrow("not-found-thrown");
  expect(getRun).toHaveBeenCalledWith("not-a-uuid");
  expect(notFound).toHaveBeenCalledOnce();
});

it("triggers notFound when the run is missing", async () => {
  getRun.mockResolvedValue(null);
  await expect(RunPage({ params: Promise.resolve({ id }) })).rejects.toThrow("not-found-thrown");
  expect(getRun).toHaveBeenCalledWith(id);
  expect(notFound).toHaveBeenCalledOnce();
});

it("triggers notFound when the stored report is corrupt", async () => {
  parseSavedReport.mockReturnValue(null);
  await expect(RunPage({ params: Promise.resolve({ id }) })).rejects.toThrow("not-found-thrown");
  expect(parseSavedReport).toHaveBeenCalledWith(report);
  expect(notFound).toHaveBeenCalledOnce();
});

it("renders the saved run for a valid id", async () => {
  const page = await RunPage({ params: Promise.resolve({ id }) });
  expect(notFound).not.toHaveBeenCalled();
  expect(getRun).toHaveBeenCalledWith(id);
  expect(parseSavedReport).toHaveBeenCalledWith(report);
  const view = findElement(page, SavedRunView);
  expect(view).not.toBeNull();
  expect(view?.props).toMatchObject({ run: { id, createdAt, report } });
});
