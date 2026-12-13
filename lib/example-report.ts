import type { RunResponse } from "./types";

// Illustrative results only. Loading this fixture makes no API requests.
export const EXAMPLE_REPORT: RunResponse = {
  suiteName: "Synthetic example: Support ticket summaries",
  totalCalls: 8,
  failedCalls: 1,
  regressions: 1,
  durationMs: 834,
  judge: {
    model: "openai/gpt-4.1-mini",
    attemptedCalls: 3,
    failedCalls: 1,
    evaluatedRows: 2,
    skippedRows: 1,
    regressions: 0,
    durationMs: 611,
  },
  rows: [
    {
      caseId: "csv-export",
      model: "openai/gpt-4o-mini",
      a: {
        output: '{"summary":"CSV export downloads an empty file; user asks for a working export."}',
        pass: true,
        checks: [{ check: "valid_json", pass: true, reason: "parsed as JSON" }],
        latencyMs: 578,
      },
      b: {
        output: "CSV export downloads an empty file; user asks for a working export.",
        pass: false,
        checks: [{ check: "valid_json", pass: false, reason: "not valid JSON" }],
        latencyMs: 493,
      },
      regressed: true,
      judge: {
        status: "scored",
        a: { pass: true, reason: "Captures the empty CSV and the request for a working export." },
        b: { pass: true, reason: "Keeps the same problem and request despite the format change." },
        regressed: false,
      },
    },
    {
      caseId: "dark-mode",
      model: "openai/gpt-4o-mini",
      a: {
        output: '{"summary":"Dark mode resets after reload; user asks to keep it enabled."}',
        pass: true,
        checks: [{ check: "valid_json", pass: true, reason: "parsed as JSON" }],
        latencyMs: 453,
      },
      b: {
        output: '{"summary":"Dark mode resets after reload; user asks to keep it enabled."}',
        pass: true,
        checks: [{ check: "valid_json", pass: true, reason: "parsed as JSON" }],
        latencyMs: 518,
      },
      regressed: false,
      judge: {
        status: "scored",
        a: { pass: true, reason: "Captures the reload trigger and the request to retain dark mode." },
        b: { pass: true, reason: "Captures the reload trigger and the request to retain dark mode." },
        regressed: false,
      },
    },
    {
      caseId: "notification-toggle",
      model: "openai/gpt-4o-mini",
      a: {
        output: '{"summary":"Notification toggle will not save; user asks to turn off reminders."}',
        pass: true,
        checks: [{ check: "valid_json", pass: true, reason: "parsed as JSON" }],
        latencyMs: 562,
      },
      b: {
        pass: null,
        checks: [],
        error: "Model call failed",
        latencyMs: 831,
      },
      regressed: false,
      judge: { status: "skipped", reason: "missing_variant" },
    },
    {
      caseId: "report-filter",
      model: "openai/gpt-4o-mini",
      a: {
        output: '{"summary":"The report ignores the date filter; user asks for matching results."}',
        pass: true,
        checks: [{ check: "valid_json", pass: true, reason: "parsed as JSON" }],
        latencyMs: 663,
      },
      b: {
        output: '{"summary":"The report includes dates outside the filter; user asks to limit results to the selected dates."}',
        pass: true,
        checks: [{ check: "valid_json", pass: true, reason: "parsed as JSON" }],
        latencyMs: 724,
      },
      regressed: false,
      judge: { status: "error", code: "invalid_output" },
    },
  ],
};
