import { expect, it } from "vitest";
import support from "../data/suites/support.json";
import { SAMPLE_SUITES, SUPPORT_SUITE } from "./sample-suites";
import { SuiteSchema } from "./types";

it("exposes valid Support samples without including prompts in run metadata", () => {
  expect(SAMPLE_SUITES).toContain(SUPPORT_SUITE);
  const { promptA, promptB, ...metadata } = SuiteSchema.parse(support);
  expect(SUPPORT_SUITE.examples).toEqual({ promptA, promptB });
  expect(SUPPORT_SUITE.metadata).toEqual(metadata);
  expect(metadata.cases).toHaveLength(5);
  expect(metadata.models).toHaveLength(2);
});
