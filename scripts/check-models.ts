import { generateText } from "ai";

// Live verification for the ten-model allow-list.
//
// Usage: node node_modules/tsx/dist/cli.mjs scripts/check-models.ts
//
// Reads AI_GATEWAY_API_KEY from the environment, sends one tiny prompt to
// each candidate chat model through the Vercel AI Gateway, and prints one
// line per model: provider, model id, OK or FAIL, and latency in ms.
// Calls mirror how lib/run.ts invokes generateText (plain Gateway model
// string, 256 output tokens, no SDK retries) with a 20-second per-call
// timeout. A model is OK only when it returns non-empty text; the script
// exits non-zero when fewer than 10 candidates are OK, because the app
// needs ten verified models from at least four providers.
//
// Do not log or commit the API key. Each run makes exactly one Gateway
// call per candidate.

const PROMPT = "Reply with the single word: ok";
const MAX_OUTPUT_TOKENS = 256;
const CALL_TIMEOUT_MS = 20_000;
const CONCURRENCY = 6;
const MIN_OK = 10;

// Candidate pool picked from the Gateway model catalog
// (GET https://ai-gateway.vercel.sh/v1/models, type "language"):
// inexpensive, fast chat models across many providers. The comment on
// each entry is the catalog's per-million-token input/output price in USD
// at selection time. Both models of the current two-model allow-list are
// included so re-verification covers them.
const CANDIDATES = [
  "openai/gpt-4o-mini",        // $0.15 / $0.60 (current allow-list)
  "openai/gpt-4.1-nano",       // $0.10 / $0.40
  "openai/gpt-oss-20b",        // $0.03 / $0.14
  "google/gemini-2.5-flash-lite", // $0.10 / $0.40 (current allow-list)
  "google/gemini-3.1-flash-lite", // $0.25 / $1.50
  "anthropic/claude-haiku-5.5",   // $0.10 / $0.50
  "meta/llama-4-scout",           // $0.17 / $0.66
  "meta/llama-3.1-8b",            // $0.22 / $0.22
  "mistral/mistral-small",        // $0.15 / $0.60
  "mistral/ministral-8b",         // $0.15 / $0.15
  "deepseek/deepseek-v4-flash",   // $0.13 / $0.26
  "deepseek/deepseek-v3.1",       // $0.25 / $0.95
  "zai/glm-5.3-flash",            // $0.15 / $0.50
  "zai/glm-4.7-flash",            // $0.07 / $0.40
  "xiaomi/mimo-v2.6-flash",       // $0.14 / $0.28
  "nvidia/nemotron-3.5-lightning", // $0.06 / $0.16
  "alibaba/qwen3.7-flash",        // $0.03 / $0.13
  "amazon/nova-lite",             // $0.06 / $0.24
] as const;

type CheckResult = { id: string; ok: boolean; latencyMs: number; note: string };

async function checkModel(id: string): Promise<CheckResult> {
  const started = performance.now();
  const abortSignal = AbortSignal.timeout(CALL_TIMEOUT_MS);
  try {
    const { text, finishReason } = await generateText({
      model: id,
      prompt: PROMPT,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      maxRetries: 0,
      abortSignal,
    });
    const latencyMs = Math.round(performance.now() - started);
    const ok = text.trim().length > 0;
    return { id, ok, latencyMs, note: ok ? "" : `empty output (finishReason: ${finishReason})` };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    if (abortSignal.aborted) return { id, ok: false, latencyMs, note: "timed out" };
    const name = error instanceof Error ? error.name : typeof error;
    return { id, ok: false, latencyMs, note: `call failed (${name})` };
  }
}

// Small in-repo concurrency limiter; no new dependencies.
async function mapLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (;;) {
        const index = next++;
        if (index >= items.length) return;
        results[index] = await run(items[index]);
      }
    }),
  );
  return results;
}

async function main() {
  if (!process.env.AI_GATEWAY_API_KEY) {
    throw new Error("Set AI_GATEWAY_API_KEY in the environment before running this script.");
  }
  const results = await mapLimit(CANDIDATES, CONCURRENCY, checkModel);
  for (const { id, ok, latencyMs, note } of results) {
    const provider = id.split("/")[0];
    console.log(`${provider.padEnd(10)} ${id.padEnd(32)} ${ok ? "OK  " : "FAIL"} ${String(latencyMs).padStart(6)}ms ${note}`);
  }
  const okModels = results.filter((result) => result.ok);
  const okProviders = new Set(okModels.map(({ id }) => id.split("/")[0]));
  console.log(`\n${okModels.length}/${CANDIDATES.length} candidates OK across ${okProviders.size} providers.`);
  if (okModels.length < MIN_OK) {
    console.error(`Fewer than ${MIN_OK} models verified; do not shrink the allow-list.`);
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Model verification failed.");
  process.exitCode = 1;
});
