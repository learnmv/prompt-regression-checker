// The ten live-verified Gateway models (verified 2026-12-13 through
// scripts/check-models.ts; see tasks/TASK-21/model-verification.md). Pure
// data so the schema, the picker, and the tests share one allow-list, and
// safe for the client bundle.
export const MODEL_CATALOG = [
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

export type ModelId = (typeof MODEL_CATALOG)[number];

// The three cheapest verified models: the picker's default selection and the
// sample suite's list, so a casual run stays cheap.
export const DEFAULT_MODELS: ModelId[] = [
  "openai/gpt-oss-20b",
  "alibaba/qwen3.7-flash",
  "nvidia/nemotron-3.5-lightning",
];

export const providerOf = (id: string) => id.split("/", 1)[0];

export function groupedModels(): { provider: string; models: ModelId[] }[] {
  const groups: { provider: string; models: ModelId[] }[] = [];
  for (const id of MODEL_CATALOG) {
    const provider = providerOf(id);
    const existing = groups.find((group) => group.provider === provider);
    if (existing) existing.models.push(id);
    else groups.push({ provider, models: [id] });
  }
  return groups;
}
