import support from "../data/suites/support.json";
import type { TestCase } from "./types";

type SuiteFile = {
  name: string;
  promptA: string;
  promptB: string;
  models: string[];
  judge: string;
  cases: TestCase[];
};

export function sampleSuite(id: string, label: string, { name, promptA, promptB, models, judge, cases }: SuiteFile) {
  return { id, label, examples: { promptA, promptB }, metadata: { name, models, judge, cases } };
}

export const SUPPORT_SUITE = sampleSuite("support", "Support", support);
export const SAMPLE_SUITES = [SUPPORT_SUITE];
