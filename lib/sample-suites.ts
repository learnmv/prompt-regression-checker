import support from "../data/suites/support.json";
import { SuiteSchema, type Suite } from "./types";

export function sampleSuite(id: string, label: string, { name, promptA, promptB, models, judge, cases }: Suite) {
  return { id, label, examples: { promptA, promptB }, metadata: { name, models, judge, cases } };
}

export const SUPPORT_SUITE = sampleSuite("support", "Support", SuiteSchema.parse(support));
export type SampleSuite = ReturnType<typeof sampleSuite>;
type SampleCatalog = [SampleSuite, ...SampleSuite[]];
export const SAMPLE_SUITES: SampleCatalog = [SUPPORT_SUITE];

export function getSampleSuites(edge?: Suite): SampleCatalog {
  return edge ? [...SAMPLE_SUITES, sampleSuite("edge", "Edge cases (Droid-generated)", edge)] : SAMPLE_SUITES;
}
