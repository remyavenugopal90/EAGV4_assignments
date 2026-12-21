# RecipeSnap – Chrome Extension

Extract recipes from cooking websites in one click, scale servings, and keep a searchable collection of favourites.

## Install (takes about a minute)
1. Unzip `RecipeSnap.zip`.
2. In Chrome, open `chrome://extensions`.
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select the unzipped `RecipeSnap` folder.
5. Pin RecipeSnap from the puzzle-piece menu so the icon stays in your toolbar.

## Use
- Open any recipe page and click the RecipeSnap icon (or press **Alt+Shift+R**).
  The recipe appears in the popup with its name, image, prep, cook and total time, ingredients and steps. You stay on the website.
- **Servings:** use − / + or type a number. Ingredient quantities are recalculated and shown in orange, including fractions (½ → 1/4), mixed numbers (1 1/2) and ranges (2-3). If the site doesn't list servings, the control works as a batch multiplier (×0.5, ×1.5, ×2 …).
- **Tick off** ingredients as you gather them.
- **Save recipe** adds it to your favourites. Click it again to remove it.
- **Copy** puts the recipe on your clipboard as plain text, with the scaled quantities.
- **Saved tab:** browse your favourites and search them by recipe name or ingredient. Every word you type must match, so `chicken garlic` finds recipes containing both. Open a saved recipe to scale it, open the original page, or delete it.

## Kitchen Agent (v1.2)
Click **🤖 Agent** in the popup to open a side panel where an agent reads recipes, scales them, converts
to grams and builds shopping lists with tools, showing every step. See the README at the repository root.

## AI extraction (v1.1)
When a page has no recipe markup, or you want a second opinion, click **✨ Extract with AI**.
- Pick the model in the dropdown: **Gemini Flash** (`gemini-3.8-flash`) or **Claude Haiku** (`claude-haiku-5-5`).
- **Streaming:** the model's reply appears in the dark panel as it arrives, with a live timer.
- **Structured output:** the model must return one JSON object that follows `RECIPE_SCHEMA` in `schema.js`
  (`is_recipe, name, servings, prep_minutes, cook_minutes, total_minutes, ingredients[], steps[]`).
- **Validation and retry:** every reply is parsed and validated. If it fails, RecipeSnap retries **once**,
  sending the model its previous reply plus the exact validation errors. If the second reply also fails, the errors are shown.
- Under the recipe you see: attempts, time to first token, total time, tokens and cost.

### Setup
1. Get an API key from Google AI Studio (aistudio.google.com) and/or the Claude Console (platform.claude.com).
2. Click ⚙ in the popup (or right-click the icon → Options) and paste the keys. Model IDs and prices can be edited there too.

### Benchmark
Settings → **Open benchmark** runs the baseline task set (`tasks.json`, 10 page texts with known answers) on both models,
through the same streaming + validation + retry code as the popup, and produces a results table
(copy as Markdown or download `RESULTS.md` / `results.csv`).
A run counts as a **success** when the reply is schema-valid (after at most one retry) and its fields match the expected answer.

## How extraction works
1. **schema.org Recipe JSON-LD**: used by most recipe sites and WordPress recipe plugins (WP Recipe Maker, Tasty, Mediavine Create …). This is the most accurate source.
2. **schema.org microdata** (`itemprop="recipeIngredient"` …).
3. **Layout heuristics**: known recipe-card classes, then "Ingredients" / "Instructions" headings followed by lists, plus "Prep time: 15 mins" style text.

Missing fields from one method are filled in from the next.

## Privacy
Saved recipes and API keys stay in your browser (`chrome.storage.local`). RecipeSnap only reads the page you're on when you click the icon (the `activeTab` permission). The normal extraction makes no network requests. **AI extraction** sends the visible text of the current page (up to 15,000 characters) to the provider you selected, and nowhere else.

## Files
| File | Purpose |
|---|---|
| `manifest.json` | Manifest V3 configuration |
| `extractor.js` | Injected into the page to find the recipe |
| `scaler.js` | Quantity parsing, scaling and fraction formatting |
| `popup.html / .css / .js` | Popup UI, AI extraction panel, saving and search |
| `schema.js` | JSON schema for model replies and the validator |
| `llm.js` | Gemini and Claude streaming calls, retry-once logic, token and cost tracking |
| `options.html / .js` | Settings: API keys, model IDs, prices |
| `bench.html / .js`, `tasks.json` | Benchmark page and the baseline task set |
| `RESULTS.md` | Model comparison table |
| `agent.html / agent.css / agent-panel.js` | Kitchen Agent side panel: reasoning chain, log export |
| `agent.js` | Agent loop with Gemini and Claude tool calling |
| `tools.js` | The agent's 5 tools and their schemas |
| `icons/` | Toolbar icons |
