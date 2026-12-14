import { expect, it, vi } from "vitest";
import RegressionReport from "../../../components/RegressionReport";
import type { RunResponse } from "../../../lib/types";
import SavedRunView from "../../../components/SavedRunView";

vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("../../../lib/db", () => ({ getRun: vi.fn(), parseSavedReport: vi.fn(), saveRun: vi.fn() }));
vi.mock("../../../components/RegressionReport", () => ({ default: vi.fn(() => null) }));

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

it("renders the header and passes the stored report through", () => {
  const view = SavedRunView({
    run: { id: "2b0a4835-a378-4353-a378-10ea0ce2b5be", createdAt: "2026-12-14T00:04:00.000Z", report },
  });
  const text = JSON.stringify(view);
  expect(text).toContain("Saved report: prompts are not stored.");
  expect(text).toContain("Support ticket summarizer");
  expect(text).toContain("2026-12-14 00:04 UTC");
  const reportElement = findElement(view, RegressionReport);
  expect(reportElement).not.toBeNull();
  expect(reportElement?.props).toEqual({ data: report, source: "run" });
});
