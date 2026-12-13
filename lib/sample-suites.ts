import support from "../data/suites/support.json";
import { SuiteSchema, type Suite } from "./types";

export function sampleSuite(id: string, label: string, { name, promptA, promptB, models, judge, cases }: Suite) {
  return { id, label, examples: { promptA, promptB }, metadata: { name, models, judge, cases } };
}

export const SUPPORT_SUITE = sampleSuite("support", "Support", SuiteSchema.parse(support));
export const SAMPLE_SUITES = [SUPPORT_SUITE];
