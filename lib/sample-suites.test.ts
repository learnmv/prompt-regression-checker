import { expect, it } from "vitest";
import support from "../data/suites/support.json";
import { getSampleSuites, SAMPLE_SUITES, SUPPORT_SUITE } from "./sample-suites";
import { SuiteSchema } from "./types";

it("exposes valid Support samples without including prompts in run metadata", () => {
  expect(SAMPLE_SUITES).toContain(SUPPORT_SUITE);
  const { promptA, promptB, ...metadata } = SuiteSchema.parse(support);
  expect(SUPPORT_SUITE.examples).toEqual({ promptA, promptB });
  expect(SUPPORT_SUITE.metadata).toEqual(metadata);
  expect(metadata.cases).toHaveLength(5);
  expect(metadata.models).toHaveLength(2);
});

it("adds a labeled Edge option only when a validated fixture is available", () => {
  expect(getSampleSuites()).toEqual([SUPPORT_SUITE]);
  const edge = { ...SuiteSchema.parse(support), name: "Synthetic Edge options", promptA: "Edge A" };
  const choices = getSampleSuites(edge);
  expect(choices).toHaveLength(2);
  expect(choices[0]).toBe(SUPPORT_SUITE);
  expect(choices[1]).toMatchObject({
    id: "edge",
    label: "Edge cases (Droid-generated)",
    examples: { promptA: "Edge A" },
    metadata: { name: "Synthetic Edge options" },
  });
});
