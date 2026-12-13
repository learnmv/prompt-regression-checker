import { z } from "zod";

export const CaseSchema = z.object({
  id: z.string().min(1),
  input: z.string().min(1),
  expect: z.string(),
  checks: z.array(z.string()),
});

export const SuiteSchema = z.object({
  name: z.string().min(1),
  promptA: z.string().min(1),
  promptB: z.string().min(1),
  models: z.array(z.string().min(1)).min(1),
  judge: z.string().min(1),
  cases: z.array(CaseSchema).min(1),
});

export type Suite = z.infer<typeof SuiteSchema>;
export type TestCase = z.infer<typeof CaseSchema>;

export type CheckResult = { check: string; pass: boolean; reason: string };

export type PromptResult = {
  output: string;
  pass: boolean;
  checks: CheckResult[];
  error?: string;
  latencyMs: number;
};

export type RunRow = {
  caseId: string;
  model: string;
  a: PromptResult;
  b: PromptResult;
  regressed: boolean;
};

export type RunResponse = {
  suiteName: string;
  totalCalls: number;
  failedCalls: number;
  regressions: number;
  durationMs: number;
  rows: RunRow[];
};
