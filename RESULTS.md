# RecipeSnap – model comparison

Run on 2026-12-18 16:35 · 10 tasks × 1 run(s) per model · streaming, JSON schema validation, max 1 retry.

| Model | Success | Valid JSON (1st try) | Schema-valid (after retry) | Retries used | Median latency | Median first token | Total cost | Cost / task |
|---|---|---|---|---|---|---|---|---|
| Gemini Flash (`gemini-3.8-flash`) | 0/10 (0%) | 0/10 (0%) | 0/10 (0%) | 0 | – | – | $0.0000 | $0.00000 |
| Claude Haiku (`claude-haiku-5-5`) | 10/10 (100%) | 4/10 (40%) | 10/10 (100%) | 6 | 2.47 s | 0.82 s | $0.0050 | $0.00050 |

- **Success**: schema-valid reply (after at most one retry) whose fields match the expected answer.
- **Valid JSON (1st try)**: the first reply parsed and passed the schema with no retry.
- **Latency**: from request start to the final valid reply, including any retry. **First token**: time until streamed text started arriving.
- **Cost**: from token counts reported by each API × list price per 1M tokens: Gemini Flash $0.75 in / $3.75 out; Claude Haiku $0.1 in / $0.5 out.

## Per task

| Task | Model | Result | Attempts | Latency | Cost | Notes |
|---|---|---|---|---|---|---|
| t01-clean-card | Gemini Flash | ❌ fail | 1 | 2.69 s | $0.00000 | Gemini error 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.. |
| t01-clean-card | Claude Haiku | ✅ pass | 1 | 1.54 s | $0.00024 |  |
| t02-blog-story | Gemini Flash | ❌ fail | 1 | 92.16 s | $0.00000 | Gemini error 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.
Please retry in 15h22m55.06451474s.. |
| t02-blog-story | Claude Haiku | ✅ pass | 2 | 4.44 s | $0.00081 |  |
| t03-no-servings | Gemini Flash | ❌ fail | 1 | 0.13 s | $0.00000 | Gemini error 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.
Please retry in 15h22m50.501279486s.. |
| t03-no-servings | Claude Haiku | ✅ pass | 2 | 2.50 s | $0.00046 |  |
| t04-hours-and-minutes | Gemini Flash | ❌ fail | 1 | 0.13 s | $0.00000 | Gemini error 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.
Please retry in 15h22m47.87799581s.. |
| t04-hours-and-minutes | Claude Haiku | ✅ pass | 1 | 1.31 s | $0.00023 |  |
| t05-metric-indian | Gemini Flash | ❌ fail | 1 | 0.12 s | $0.00000 | Gemini error 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.
Please retry in 15h22m46.43931704s.. |
| t05-metric-indian | Claude Haiku | ✅ pass | 1 | 1.47 s | $0.00028 |  |
| t06-servings-range | Gemini Flash | ❌ fail | 1 | 0.92 s | $0.00000 | Gemini error 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.. |
| t06-servings-range | Claude Haiku | ✅ pass | 2 | 4.78 s | $0.00078 |  |
| t07-two-components | Gemini Flash | ❌ fail | 1 | 92.19 s | $0.00000 | Gemini error 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.
Please retry in 15h21m7.130577012s.. |
| t07-two-components | Claude Haiku | ✅ pass | 1 | 1.62 s | $0.00024 |  |
| t08-paragraph-steps | Gemini Flash | ❌ fail | 1 | 0.12 s | $0.00000 | Gemini error 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.
Please retry in 15h21m5.344902085s.. |
| t08-paragraph-steps | Claude Haiku | ✅ pass | 2 | 5.71 s | $0.00097 |  |
| t09-not-a-recipe | Gemini Flash | ❌ fail | 1 | 0.11 s | $0.00000 | Gemini error 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.
Please retry in 15h20m59.516315305s.. |
| t09-not-a-recipe | Claude Haiku | ✅ pass | 2 | 2.44 s | $0.00048 |  |
| t10-recipe-index | Gemini Flash | ❌ fail | 1 | 0.12 s | $0.00000 | Gemini error 429: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. 
* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.
Please retry in 15h20m56.964386629s.. |
| t10-recipe-index | Claude Haiku | ✅ pass | 2 | 2.94 s | $0.00049 |  |