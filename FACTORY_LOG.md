# Factory development log

This log records what Git shows and names the exact revision covered by historical verification. A `Co-authored-by: factory-droid[bot]` trailer credits Droid for the commit. It does not establish which tools, prompts, or model calls were used.

## Git history

Commits on `main` through [98c1f63](https://github.com/learnmv/prompt-regression-checker/commit/98c1f633a05f3c64b9df1d702045889f37ed7984), oldest first. Droid co-authored each non-merge commit below.

| Commit | Git subject |
| --- | --- |
| [1dceea0](https://github.com/learnmv/prompt-regression-checker/commit/1dceea05913050be53f4650e85625501058cf0f3) | Initial commit |
| [ef85038](https://github.com/learnmv/prompt-regression-checker/commit/ef85038c08ae86e2979009ec4e2bac51da8c8b91) | Add step 1: run suite across models and flag regressions |
| [dd89a53](https://github.com/learnmv/prompt-regression-checker/commit/dd89a53695f33c57b9e096e9f62f1f6cfa1c64c8) | Tighten prompt output rule validation |
| [f1e9ed9](https://github.com/learnmv/prompt-regression-checker/commit/f1e9ed950ee56aef0063e9f1c3185ae75fdce0bb) | Bound suite runs and distinguish model errors |
| [d18814b](https://github.com/learnmv/prompt-regression-checker/commit/d18814b746e49cb5cbf36ba63048c86bdb97a787) | Merge [PR #1](https://github.com/learnmv/prompt-regression-checker/pull/1) from learnmv/droid/prompt-regression-step-1 |
| [1688a12](https://github.com/learnmv/prompt-regression-checker/commit/1688a12b820c26032c2a0aac5043e8e545ccb584) | Add opt-in semantic judging for prompt runs |
| [f32eb68](https://github.com/learnmv/prompt-regression-checker/commit/f32eb68099d791a83b29c02e55e6f40919487b0a) | Merge [PR #2](https://github.com/learnmv/prompt-regression-checker/pull/2) from learnmv/droid/prompt-regression-step-2 |
| [b5a1d66](https://github.com/learnmv/prompt-regression-checker/commit/b5a1d66e1e2faa5d00c66a2e2a5f57c5ffde2d82) | Make sample comparison prompts editable |
| [032ad13](https://github.com/learnmv/prompt-regression-checker/commit/032ad1393267d7f29c238dc5071ba84693b1bfc1) | Merge [PR #3](https://github.com/learnmv/prompt-regression-checker/pull/3) from learnmv/droid/prompt-comparison-inputs |
| [76ec353](https://github.com/learnmv/prompt-regression-checker/commit/76ec353e24ea2c3bfd8425ccede69e4981a1afc2) | Build no-sign-in prompt regression demo |
| [98c1f63](https://github.com/learnmv/prompt-regression-checker/commit/98c1f633a05f3c64b9df1d702045889f37ed7984) | Merge [PR #4](https://github.com/learnmv/prompt-regression-checker/pull/4) from learnmv/droid/regression-demo |

## Verified no-sign-in baseline

Historical verification was recorded for [76ec353](https://github.com/learnmv/prompt-regression-checker/commit/76ec353e24ea2c3bfd8425ccede69e4981a1afc2): `npm test` passed 95 tests in five files; `npm run typecheck`, `npm run build`, and `git diff --check origin/main...HEAD` passed. Browser verification intercepted the run API and checked the exact request and the credential-free example path (no POST), plus report filters and preservation of prompt edits after errors.

The tested commit and [merge commit 98c1f63](https://github.com/learnmv/prompt-regression-checker/commit/98c1f633a05f3c64b9df1d702045889f37ed7984) have the same Git tree (`3c3c3961fe8a9714deb25fb5231750034974ab82`). This evidence does not cover later changes, a hosted deployment, live providers, or real Droid generation.

## Hackathon improvements

Each revision below passed the listed tests, type checking, a production build, and a Git whitespace check before committing. These counts do not include live provider or Factory model calls.

| Commit | Change | Tests passed |
| --- | --- | ---: |
| [9956702](https://github.com/learnmv/prompt-regression-checker/commit/9956702528933cc16fbcab83003138760853d3dd) | Support picker and explicit sample prompts | 96 |
| [95d2081](https://github.com/learnmv/prompt-regression-checker/commit/95d2081ef6363654148581011bf7e46cafef020e) | JSON case editor and request validation | 113 |
| [e97d8ee](https://github.com/learnmv/prompt-regression-checker/commit/e97d8eeb8b31de486dea01146f3a745bd4697e39) | Optional validated Edge discovery and fake-executable generator tests | 129 |
| [7c6cb3b](https://github.com/learnmv/prompt-regression-checker/commit/7c6cb3bbd45803398172dc41558b864ac282a906) | Rule headline based on evaluated report rows | 133 |

Engineering was omitted because the exact fixture was not supplied. No placeholder fixture was substituted.
