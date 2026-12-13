import { z } from "zod";
import { parseCheck } from "./checks";

const models = ["openai/gpt-4o-mini", "google/gemini-2.5-flash-lite"] as const;
const nonblank = (max: number) =>
  z.string().max(max).refine((value) => value.trim().length > 0, "Must not be blank");
const distinct = (values: readonly string[]) => new Set(values).size === values.length;
const check = nonblank(120).refine(
  (value) => !("reason" in parseCheck(value)),
  "Use valid_json, max_words:N (a nonnegative safe integer), or must_include:word",
);

export const CaseSchema = z.object({
  id: nonblank(64),
  input: nonblank(2_000),
  expect: z.string().max(2_000),
  checks: z.array(check).min(1).max(5).refine(distinct, "Checks must be distinct"),
});

export const SuiteSchema = z.object({
  name: nonblank(120),
  promptA: nonblank(1_000),
  promptB: nonblank(1_000),
  models: z.array(z.enum(models)).min(1).max(models.length).refine(distinct, "Models must be distinct"),
  judge: nonblank(120),
  cases: z.array(CaseSchema).min(1).max(5).refine(
    (cases) => distinct(cases.map(({ id }) => id)),
    "Case IDs must be distinct",
  ),
});

export type Suite = z.infer<typeof SuiteSchema>;
export type TestCase = z.infer<typeof CaseSchema>;

export type CheckResult = { check: string; pass: boolean; reason: string };

export type PromptResult = {
  output: string;
  pass: boolean;
  checks: CheckResult[];
  latencyMs: number;
} | {
  pass: null;
  checks: [];
  error: string;
  latencyMs: number;
};

export type JudgeVerdict = { pass: boolean; reason: string };

export type JudgeResult =
  | { status: "scored"; a: JudgeVerdict; b: JudgeVerdict; regressed: boolean }
  | { status: "skipped"; reason: "missing_variant" | "missing_expect" | "input_limit" | "deadline" | "inconclusive_reference" }
  | { status: "error"; code: "timeout" | "gateway_error" | "invalid_output" };

export type JudgeSummary = {
  model: string;
  attemptedCalls: number;
  failedCalls: number;
  evaluatedRows: number;
  skippedRows: number;
  regressions: number;
  durationMs: number;
};

export type RunRow = {
  caseId: string;
  model: string;
  a: PromptResult;
  b: PromptResult;
  regressed: boolean;
  judge?: JudgeResult;
};

export type RunResponse = {
  suiteName: string;
  totalCalls: number;
  failedCalls: number;
  regressions: number;
  durationMs: number;
  rows: RunRow[];
  judge?: JudgeSummary;
};
