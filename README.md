# prompt-regression-checker

Did your new prompt make things worse? Give it an old prompt (A), a new prompt (B), and some test cases. It runs every case with both prompts on several models, applies rule checks to each output, and shows which cases regressed (A passed, B failed).

Built with Next.js (App Router), TypeScript, and the [Vercel AI SDK](https://ai-sdk.dev). All model calls go through the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway), so one credential covers every provider.

## Setup

Requires Node.js 20.9 or newer.

```bash
npm install
```

Give the app an AI Gateway credential for local development. Pick one:

- **API key:** copy `.env.example` to `.env.local` and set `AI_GATEWAY_API_KEY`. Create a key in the Vercel dashboard under **AI Gateway > API Keys**.
- **Vercel OIDC token:** link the project and pull its env vars. This writes a short-lived `VERCEL_OIDC_TOKEN` to `.env.local` (rerun every 12 hours).

  ```bash
  vercel link
  vercel env pull .env.local
  ```

`.env.local` is gitignored. Never commit keys.

## Run

```bash
npm run dev
```

Open http://localhost:3000 and click **Run sample**. It posts `data/suite.json` to `/api/run` and shows a table with each case, model, A pass/fail, B pass/fail, and whether B regressed, plus the total model calls and time taken. Expand **output** in any cell to see the raw model reply.

Other scripts:

```bash
npm test           # unit tests for the rule checks
npm run typecheck  # tsc --noEmit
npm run build      # production build
```

## Deploy

```bash
vercel deploy
```

On Vercel the AI Gateway authenticates with OIDC automatically. No API key is needed in project settings.

## Suite format

```jsonc
{
  "name": "Support ticket summarizer",
  "promptA": "old system prompt",
  "promptB": "new system prompt",
  "models": ["openai/gpt-4o-mini", "google/gemini-2.5-flash-lite"],
  "judge": "openai/gpt-5-mini",          // reserved for a later step, not used yet
  "cases": [
    { "id": "double-charge", "input": "ticket text", "expect": "what a good answer looks like", "checks": ["valid_json", "max_words:60"] }
  ]
}
```

Each case runs as `generateText({ model, system: promptA | promptB, prompt: case.input })`. Model ids are AI Gateway ids (`creator/model`).

### Checks

| Check | Passes when |
| --- | --- |
| `valid_json` | The whole output parses as JSON. A single surrounding Markdown code fence is allowed. |
| `max_words:N` | The output has at most N whitespace-separated words. |
| `must_include:word` | The output contains `word` (case-insensitive substring). |

Unknown or malformed checks fail with a reason, so a typo can't pass silently. A model call that errors counts as a fail.

## API

`POST /api/run` with a suite as the JSON body. Returns:

```jsonc
{
  "suiteName": "...",
  "totalCalls": 20,
  "failedCalls": 0,
  "regressions": 8,
  "durationMs": 4210,
  "rows": [
    {
      "caseId": "double-charge",
      "model": "openai/gpt-4o-mini",
      "a": { "output": "...", "pass": true, "checks": [{ "check": "valid_json", "pass": true, "reason": "parsed as JSON" }], "latencyMs": 900 },
      "b": { "output": "...", "pass": false, "checks": [ ... ], "latencyMs": 1100 },
      "regressed": true
    }
  ]
}
```

An invalid suite returns 400 with a list of issues. A suite that would need more than 200 model calls is rejected.
