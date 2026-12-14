# prompt-regression-checker

## Who it's for

This is for people editing prompts who need to see whether a revision made model answers worse. Compare the baseline and revision side by side to distinguish rule regressions from calls that failed.

Built with Next.js (App Router), TypeScript, and the [Vercel AI SDK](https://ai-sdk.dev). The app's live model calls go through the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway), so one credential covers every provider.

## Try it in 30 seconds

From an installed checkout:

1. Start the app with `npm run dev` and open [localhost:3000](http://localhost:3000).
2. Click **View example report**. It shows a labeled, synthetic report with four case/model pairs and does not change either prompt.
3. Open **Regressions** and **Errors** to compare a rule failure with a model call that could not be evaluated.

The example needs no Gateway key, sends no request to the comparison API, and makes no model calls.

## Setup

Requires Node.js 20.9 or newer.

```bash
npm ci
```

For local model calls, copy `.env.example` to the gitignored `.env.local`. Create a key in the Vercel dashboard under **AI Gateway > API Keys**, then set `AI_GATEWAY_API_KEY` in `.env.local`. Never commit the key or expose it to the browser. Tests do not need a key.

## Run a live comparison

1. Open the local demo at [localhost:3000](http://localhost:3000).
2. Choose a **Sample suite**.
3. Select models with the **Models** checkboxes, grouped by provider. **Cheap 3** keeps the three cheapest verified models (the default); **Select all** takes all ten.
4. Click **Load sample prompts** to replace both fields with the selected examples, or enter your own synthetic baseline and revision. Both fields start blank and accept up to 1,000 characters each.
5. Click **Run comparison** to send the exact prompt text with the case and model list.

A live comparison requires Gateway access and makes up to 100 paid or credit-metered generation calls. Use synthetic prompts and tickets only. There is no sign-in or suite upload. Prompts are never stored; optional run history saves finished reports only (see below).

The bundled Support suite has five cases and defaults to the Cheap 3 models. Engineering is not bundled. Expand **Test cases (JSON)** to edit one to five cases with distinct IDs. For a no-call validation demo, remove a comma and then click **Reset to sample** to restore the selected suite's cases without changing either prompt.

Each report row compares A and B for one case and model. The headline counts evaluated pairs and rule regressions across the entire report, even when filtered. If either model call errors, the pair is unavailable for rule comparison, not a regression. Semantic judge results are separate. A per-model summary above the table lists each model's regressions and errors, worst first.

## Models and cost

A run may use one to ten models from the verified allow-list below: ten models across nine providers, each live-checked through the Vercel AI Gateway on 2026-12-13. Latency is a single tiny call per model; a cold start can be slower, and a model that drops out of one run usually answers the next.

Model calls scale as **calls = cases × models × 2**: every case runs both prompt variants on every selected model. Five cases on the default **Cheap 3** selection is 30 calls, roughly $0.002; all ten models on five cases is 100 calls, at most about $0.03 and typically $0.01–0.02. The opt-in judge adds up to 10 calls at its own price. The run panel shows the live call count as you change the selection.

| Provider | Gateway model id | Live latency | $/M in | $/M out | Per-call cost |
| --- | --- | --- | --- | --- | --- |
| openai | `openai/gpt-4o-mini` | 767 ms | 0.15 | 0.60 | $0.00027 |
| google | `google/gemini-2.5-flash-lite` | 456 ms | 0.10 | 0.40 | $0.00018 |
| openai | `openai/gpt-oss-20b` | 668 ms | 0.03 | 0.14 | $0.00006 |
| alibaba | `alibaba/qwen3.7-flash` | 2,762 ms | 0.03 | 0.13 | $0.00006 |
| nvidia | `nvidia/nemotron-3.5-lightning` | 321 ms | 0.06 | 0.16 | $0.00009 |
| anthropic | `anthropic/claude-haiku-5.5` | 393 ms | 0.10 | 0.50 | $0.00020 |
| meta | `meta/llama-4-scout` | 387 ms | 0.17 | 0.66 | $0.00030 |
| mistral | `mistral/mistral-small` | 485 ms | 0.15 | 0.60 | $0.00027 |
| deepseek | `deepseek/deepseek-v4-flash` | 470 ms | 0.13 | 0.26 | $0.00016 |
| amazon | `amazon/nova-lite` | 403 ms | 0.06 | 0.24 | $0.00011 |

Per-call cost is this app's worst case: about 750 input tokens (a 1,000-character prompt plus a 2,000-character case) and 256 output tokens at the cap. The **Cheap 3** preset selects the three cheapest verified models, `openai/gpt-oss-20b`, `alibaba/qwen3.7-flash`, and `nvidia/nemotron-3.5-lightning`, and is the picker's default.

To re-verify these models later, run `node node_modules/tsx/dist/cli.mjs scripts/check-models.ts` with `AI_GATEWAY_API_KEY` in the environment.

## Generate edge cases with Factory Droid

The credential-free demo does not need generated cases. From an installed Windows checkout with Factory access, run:

~~~powershell
powershell.exe -NoProfile -File .\scripts\gen-cases.ps1 -Name synthetic
~~~

If Droid is not on PATH, supply the full executable path with `-DroidPath`. The wrapper uses Factory model access, not the app's Gateway key. It runs in temporary scratch with restricted file tools and folder-trust checks; scratch is not a sandbox. If local trust or tool policy blocks it, do not bypass those controls.

The wrapper validates and saves `data/suites/synthetic.edge.json` without overwriting an existing file. Review generated content before using it. Reopen the demo to see **Edge cases (Droid-generated)** when a valid fixture is available. A generated Edge suite is not an Engineering suite. To validate an existing file locally without generation, use:

~~~powershell
node .\node_modules\tsx\dist\cli.mjs .\scripts\validate-suite.ts .\data\suites\synthetic.edge.json
~~~

The generator was tested with a fake local executable, not real Factory generation. See [FACTORY_LOG.md](FACTORY_LOG.md).

## Optional semantic judge

Rule-only is the default. For a private local run, add `ENABLE_SEMANTIC_JUDGE=1` to `.env.local`, restart the server, and select **Include semantic judge** before clicking **Run comparison**. This adds up to 10 calls to `openai/gpt-4.1-mini`. The judge compares the meaning, factual grounding, and urgency of both model replies to the ticket and expected result. It ignores formatting. Its verdicts and regressions are separate from the rule results. A single judge reviewing both candidates can be biased; treat its verdicts as a signal, not ground truth.

Other scripts:

```bash
npm test           # rule tests and API tests with mocked model calls
npm run typecheck  # tsc --noEmit
npm run build      # production build
```

## Run history (optional)

Off by default. With `ENABLE_RUN_HISTORY=1` on the server, every finished comparison is saved to your Supabase project and gets a share link (`/runs/<id>`).

Stored per run: the suite name, model IDs, the call/regression counters, duration, whether the judge ran, and the full report JSON (model outputs, check results, judge verdicts). Never stored: the two prompts, the suite upload, or any key. The server strips `promptA`/`promptB` before saving.

The table has row-level security enabled with no policies: anonymous visitors and signed-in Supabase users can read and write nothing through the API. Only the server, using the secret key, can. That key never reaches the browser.

To set up: copy `supabase/migrations/001_runs.sql` into the Supabase SQL editor and run it (the app never applies it). Then set `ENABLE_RUN_HISTORY=1` plus the Supabase connection variables on the server: `SUPABASE_URL` and `SUPABASE_SECRET_KEY`, the names the Vercel-Supabase integration syncs (the legacy `SUPABASE_SERVICE_ROLE_KEY` name also works; the legacy key types are deprecated in early 2027). If the integration is connected, those variables already exist.

Share links use random UUIDs and are unguessable, but anyone who has one can view that saved report. Share them deliberately. With the flag unset, nothing is saved, responses carry no `runId`, and share links return 404.

## Vercel deployment configuration

On Vercel, the AI SDK authenticates to AI Gateway with the project's OIDC token automatically. Leave `AI_GATEWAY_API_KEY` unset in Vercel project settings.

Anyone who can reach an unprotected endpoint can repeatedly trigger paid runs. The bounds below limit one request, not total spending. Before exposing 100-call runs publicly, set a Gateway spending cap plus deployment protection or rate limits. Use synthetic tickets only; do not send real customer data.

Leave `ENABLE_SEMANTIC_JUDGE` unset on reachable deployments unless access and request/spend controls are in place. It is a server switch, not authentication: once enabled, anyone who can reach the route can opt in directly, regardless of the UI checkbox. Rule-only requests also incur model costs. Treat `ENABLE_RUN_HISTORY` the same way. It is a server switch, not authentication; enabled publicly, it persists every visitor's report to your database and gives each a public link.

## Suite format

The Support suite lives in `data/suites/support.json`. Both fields start blank; **Load sample prompts** copies the selected suite's examples into the editor. The browser sends the current editor text, validated case draft, selected suite metadata, and the picker's model selection, which overrides the suite's `models`. Direct API callers still supply the full suite, including both prompts:

```jsonc
{
  "name": "Support ticket summarizer",
  "promptA": "old system prompt",
  "promptB": "new system prompt",
  "models": ["openai/gpt-4o-mini", "google/gemini-2.5-flash-lite"],
  "judge": "openai/gpt-4.1-mini",
  "cases": [
    { "id": "double-charge", "input": "ticket text", "expect": "what a good answer looks like", "checks": ["valid_json", "max_words:60"] }
  ]
}
```

Each case/model pair runs both variants in parallel. Server-side `generateText` receives the Gateway model ID (`provider/model`), the variant as `system`, and the ticket as `prompt`. `judge` and `expect` only affect opt-in judging. The judge receives the ticket, expected result, and both replies as data, not the generator prompts, model identity, or rule verdicts.

### Checks

| Check | Passes when |
| --- | --- |
| `valid_json` | The whole output parses as JSON, after trimming and removing a single surrounding Markdown code fence if present. Any JSON value passes; this does not validate fields or object shape. |
| `max_words:N` | The trimmed output has at most `N` whitespace-separated tokens. Blank text counts as zero. `N` must be a nonnegative safe integer written as decimal digits. |
| `must_include:word` | The output contains the nonempty argument as a case-insensitive literal substring. For example, `charge` matches `charged`. |

Every check must pass. Rules measure syntax and keywords, not summary accuracy or urgency. Suites containing unknown or malformed checks are rejected before generation.

## API

Send a suite to `POST /api/run` as `application/json` (up to 32 KiB). A request may contain:

- One to ten distinct models from the verified allow-list and one to five cases with distinct IDs (at most 100 calls).
- A nonblank name and judge of up to 120 characters each, and two nonblank system prompts of up to 1,000 characters each.
- Nonblank case IDs up to 64 characters, nonblank inputs up to 2,000 characters, and one to five distinct checks up to 120 characters each. Each case must include an `expect` string of up to 2,000 characters; it may be empty.

Each model call has a 256-output-token limit, no SDK retries, and a 20-second timeout, with at most 12 calls in flight. Every run shares one 50-second deadline from request entry (the route allows 60 seconds); calls that cannot start or finish by the deadline return as model errors (**Not evaluated**), never regressions. A Not evaluated pair means re-run the comparison, not that your revision regressed — a slow or cold-starting model can drop out of one run and answer the next. `totalCalls` counts dispatched SDK invocations, not billed events; `durationMs` measures elapsed run time, not the sum of call latencies. A validated run returns `200` even if some or all model calls error. Example with one model error:

```json
{
  "suiteName": "Support ticket summarizer",
  "totalCalls": 2,
  "failedCalls": 1,
  "regressions": 0,
  "durationMs": 1100,
  "rows": [{
    "caseId": "double-charge",
    "model": "openai/gpt-4o-mini",
    "a": { "output": "{}", "pass": true, "checks": [{ "check": "valid_json", "pass": true, "reason": "parsed as JSON" }], "latencyMs": 900 },
    "b": { "pass": null, "checks": [], "error": "Model call failed", "latencyMs": 1100 },
    "regressed": false
  }]
}
```

Only `a.pass: true` with `b.pass: false` is a regression. A `null` result is an upstream error, not a rule failure. Invalid JSON or an invalid suite returns `400` (with field paths for invalid suite fields), a body over 32 KiB returns `413`, and an unsupported content type returns `415`. No model calls start for rejected requests.

### Judge API

`POST /api/run?judge=1` opts in with the same suite body. The server returns `403` without calling any models if judging is disabled. Repeated or invalid `judge` query values or a disallowed judge model return `400`. `?judge=0` is identical to omitting the flag.

- On a judged run, the existing counters still describe only generation and rule checks. The separate `judge` object lists the judge model, attempted and failed calls, evaluated and skipped rows, regressions, and elapsed time.
- Each row adds a `judge` result. `scored` contains the A and B verdicts and short reasons; only A passing and B failing is a judged regression. `skipped` or `error` includes a reason code, not a verdict. Missing answers, blank expectations, oversized inputs, or insufficient time skip calls. An inconclusive reference can also skip scoring after a call. Judge failures never affect rule results.
- Up to 100 generation calls and 10 judge calls can start, with no SDK retries and a combined configured output limit of 29,440 tokens. Judge input data is limited to 16 KiB per pair. A judged run scores at most 10 pairs, rule-regressed rows first; rows beyond the cap are skipped with reason `not_selected`. Each judge call gets up to eight seconds, and generation and judging share one 50-second deadline from request entry; generation retains its 20-second per-call limit, clipped to that deadline.
