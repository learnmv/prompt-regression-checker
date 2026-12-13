import { describe, expect, it } from "vitest";
import { runChecks } from "./checks";
import { EXAMPLE_REPORT } from "./example-report";

describe("EXAMPLE_REPORT", () => {
  const { rows, judge } = EXAMPLE_REPORT;

  it("agrees with the production rule checks and counts", () => {
    const variants = rows.flatMap(({ a, b }) => [a, b]);
    expect(EXAMPLE_REPORT.totalCalls).toBe(variants.length);
    expect(EXAMPLE_REPORT.failedCalls).toBe(variants.filter(({ pass }) => pass === null).length);
    expect(EXAMPLE_REPORT.regressions).toBe(rows.filter(({ regressed }) => regressed).length);

    for (const row of rows) {
      expect(row.regressed).toBe(row.a.pass === true && row.b.pass === false);
      for (const variant of [row.a, row.b]) {
        expect(variant.latencyMs).toBeGreaterThan(0);
        expect(variant.latencyMs).toBeLessThanOrEqual(EXAMPLE_REPORT.durationMs);
        if (variant.pass === null) {
          expect(variant.checks).toEqual([]);
          expect(variant.error).toBe("Model call failed");
        } else {
          expect(runChecks(variant.output, ["valid_json"])).toEqual({
            pass: variant.pass,
            results: variant.checks,
          });
        }
      }
    }
  });

  it("shows a format-only regression, unchanged output, and separate failure states", () => {
    expect(rows).toMatchObject([
      {
        regressed: true,
        b: { checks: [{ check: "valid_json", pass: false, reason: "not valid JSON" }] },
        judge: { status: "scored", a: { pass: true }, b: { pass: true }, regressed: false },
      },
      { a: { pass: true }, b: { pass: true }, regressed: false, judge: { status: "scored", regressed: false } },
      { b: { pass: null }, regressed: false, judge: { status: "skipped", reason: "missing_variant" } },
      { a: { pass: true }, b: { pass: true }, regressed: false, judge: { status: "error", code: "invalid_output" } },
    ]);
    expect(rows[1].a).toHaveProperty("output", '{"summary":"Dark mode resets after reload; user asks to keep it enabled."}');
    expect(rows[1].b).toHaveProperty("output", '{"summary":"Dark mode resets after reload; user asks to keep it enabled."}');
  });

  it("counts scored, skipped, and failed judge rows separately", () => {
    const results = rows.map((row) => row.judge);
    expect(results).not.toContain(undefined);
    expect(judge).toMatchObject({
      attemptedCalls: results.filter((result) => result?.status !== "skipped").length,
      evaluatedRows: results.filter((result) => result?.status === "scored").length,
      failedCalls: results.filter((result) => result?.status === "error").length,
      skippedRows: results.filter((result) => result?.status === "skipped").length,
      regressions: results.filter((result) => result?.status === "scored" && result.regressed).length,
    });
  });
});
