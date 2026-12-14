import { describe, expect, it } from "vitest";
import { DEFAULT_MODELS, MODEL_CATALOG, providerOf } from "./models";

const FINAL_TEN = [
  "openai/gpt-4o-mini",
  "google/gemini-2.5-flash-lite",
  "openai/gpt-oss-20b",
  "alibaba/qwen3.7-flash",
  "nvidia/nemotron-3.5-lightning",
  "anthropic/claude-haiku-5.5",
  "meta/llama-4-scout",
  "mistral/mistral-small",
  "deepseek/deepseek-v4-flash",
  "amazon/nova-lite",
] as const;

describe("MODEL_CATALOG", () => {
  it("is exactly the ten live-verified models", () => {
    expect(MODEL_CATALOG).toHaveLength(10);
    expect([...MODEL_CATALOG].sort()).toEqual([...FINAL_TEN].sort());
  });

  it("holds ten distinct provider/model ids across at least four providers", () => {
    expect(new Set(MODEL_CATALOG).size).toBe(10);
    for (const id of MODEL_CATALOG) expect(id.split("/")).toHaveLength(2);
    expect(new Set(MODEL_CATALOG.map(providerOf)).size).toBeGreaterThanOrEqual(4);
  });

  it("keeps both incumbents so existing one- and two-model suites stay valid", () => {
    expect(MODEL_CATALOG).toContain("openai/gpt-4o-mini");
    expect(MODEL_CATALOG).toContain("google/gemini-2.5-flash-lite");
  });

  it("excludes the model that timed out on two live attempts", () => {
    expect(MODEL_CATALOG).not.toContain("openai/gpt-4.1-nano");
  });
});

describe("DEFAULT_MODELS", () => {
  it("is the three cheapest verified catalog members", () => {
    expect(DEFAULT_MODELS).toHaveLength(3);
    expect(new Set(DEFAULT_MODELS).size).toBe(3);
    expect([...DEFAULT_MODELS].sort()).toEqual([
      "alibaba/qwen3.7-flash",
      "nvidia/nemotron-3.5-lightning",
      "openai/gpt-oss-20b",
    ]);
    for (const model of DEFAULT_MODELS) expect(MODEL_CATALOG).toContain(model);
  });
});

describe("model grouping", () => {
  it("derives the provider from the id prefix", () => {
    expect(providerOf("openai/gpt-4o-mini")).toBe("openai");
    expect(providerOf("google/gemini-2.5-flash-lite")).toBe("google");
  });

  it("groups every catalog model exactly once, stably, in catalog order", () => {
    const group = (models: readonly string[]) => {
      const groups: { provider: string; models: string[] }[] = [];
      for (const model of models) {
        const provider = providerOf(model);
        const entry = groups.find((group) => group.provider === provider);
        if (entry) entry.models.push(model);
        else groups.push({ provider, models: [model] });
      }
      return groups;
    };
    const groups = group(MODEL_CATALOG);
    expect(groups.flatMap(({ models }) => models).sort()).toEqual([...MODEL_CATALOG].sort());
    expect(groups.map(({ provider }) => provider)).toEqual([...new Set(MODEL_CATALOG.map(providerOf))]);
    expect(groups.every(({ models }) => models.length >= 1)).toBe(true);
  });
});
