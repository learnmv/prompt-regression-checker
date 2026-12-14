import { describe, expect, it } from "vitest";
import { DEFAULT_MODELS, groupedModels, MODEL_CATALOG, providerOf } from "./models";

describe("verified model catalog", () => {
  it("holds ten distinct verified models across at least four providers, keeping both incumbents", () => {
    expect(MODEL_CATALOG).toHaveLength(10);
    expect(new Set(MODEL_CATALOG).size).toBe(10);
    expect(new Set(MODEL_CATALOG.map(providerOf)).size).toBeGreaterThanOrEqual(4);
    expect(MODEL_CATALOG).toContain("openai/gpt-4o-mini");
    expect(MODEL_CATALOG).toContain("google/gemini-2.5-flash-lite");
    expect(MODEL_CATALOG).not.toContain("openai/gpt-4.1-nano");
  });

  it("defaults to the three cheapest verified models", () => {
    expect(DEFAULT_MODELS).toHaveLength(3);
    expect(new Set(DEFAULT_MODELS).size).toBe(3);
    for (const model of DEFAULT_MODELS) expect(MODEL_CATALOG).toContain(model);
  });

  it("groups every catalog model under its provider in catalog order", () => {
    const groups = groupedModels();
    const flat = groups.flatMap(({ models }) => models);
    expect(flat).toHaveLength(MODEL_CATALOG.length);
    expect(new Set(flat)).toEqual(new Set(MODEL_CATALOG));
    expect(groups.map(({ provider }) => provider)).toEqual([...new Set(MODEL_CATALOG.map(providerOf))]);
    for (const { provider, models } of groups) {
      const positions = models.map((id) => MODEL_CATALOG.indexOf(id));
      expect(models.length).toBeGreaterThan(0);
      expect(models.every((id) => providerOf(id) === provider)).toBe(true);
      expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    }
  });
});
