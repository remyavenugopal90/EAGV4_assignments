# RecipeSnap – model comparison

Run on 2026-12-18 15:09 · 10 tasks × 1 run(s) per model · streaming, JSON schema validation, max 1 retry.

| Model | Success | Valid JSON (1st try) | Schema-valid (after retry) | Retries used | Median latency | Median first token | Total cost | Cost / task |
|---|---|---|---|---|---|---|---|---|
| Gemini Flash (`gemini-3.8-flash`) | 1/10 (10%) | 1/10 (10%) | 1/10 (10%) | 0 | 178.91 s | 178.12 s | $0.0011 | $0.00011 |
| Claude Haiku (`claude-haiku-5-5`) | 0/10 (0%) | 0/10 (0%) | 0/10 (0%) | 0 | – | – | $0.0000 | $0.00000 |

- **Success**: schema-valid reply (after at most one retry) whose fields match the expected answer.
- **Valid JSON (1st try)**: the first reply parsed and passed the schema with no retry.
- **Latency**: from request start to the final valid reply, including any retry. **First token**: time until streamed text started arriving.
- **Cost**: from token counts reported by each API × list price per 1M tokens: Gemini Flash $0.75 in / $3.75 out; Claude Haiku $0.1 in / $0.5 out.

## Per task

| Task | Model | Result | Attempts | Latency | Cost | Notes |
|---|---|---|---|---|---|---|
| t01-clean-card | Gemini Flash | ✅ pass | 1 | 178.91 s | $0.00108 |  |
| t01-clean-card | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Claude error 400: `temperature` is deprecated for this model.. |
| t02-blog-story | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t02-blog-story | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t03-no-servings | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t03-no-servings | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t04-hours-and-minutes | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t04-hours-and-minutes | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t05-metric-indian | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t05-metric-indian | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t06-servings-range | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t06-servings-range | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t07-two-components | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t07-two-components | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t08-paragraph-steps | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t08-paragraph-steps | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t09-not-a-recipe | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t09-not-a-recipe | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t10-recipe-index | Gemini Flash | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |
| t10-recipe-index | Claude Haiku | ❌ fail | 1 | 0.00 s | $0.00000 | Failed to fetch |