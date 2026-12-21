# RecipeSnap – an agentic AI Chrome extension

RecipeSnap started as a recipe extractor (assignment 1), got an LLM (assignment 2, see [RESULTS.md](RESULTS.md)),
and is now a **Kitchen Agent** (assignment 3): you give it a cooking task in plain words, and it calls
the LLM in a loop, uses tools, and shows every step.

**Why it needs tools:** an LLM on its own can't see your browser tab or your saved recipes, and it often
gets fraction maths and cup-to-gram conversions wrong. The agent does all of that with tools.

## The tools (`RecipeSnap/tools.js`)

| Tool | What it does | Example error the model gets back |
|---|---|---|
| `get_page_recipe()` | Reads the recipe on the open tab (JSON-LD, microdata or page layout) | "No recipe found on example.com. Tell the user to open the full recipe page…" |
| `search_saved_recipes(query)` | Searches the user's saved recipes by name or ingredient; returns ids | "No saved recipe matches "pizza". Saved recipes are: …" |
| `scale_recipe(recipe, target_servings, original_servings?)` | Scales every quantity with exact fraction maths | "Vinaigrette does not say how many servings it makes. Ask the user, or call again with original_servings" |
| `convert_to_metric(amount, unit, ingredient)` | cups/tbsp/tsp/oz/lb/sticks → grams and ml, using ingredient densities | "Unknown unit "handfuls". Supported units: cup, tbsp, …" |
| `build_shopping_list(items[])` | Scales several recipes and adds up matching ingredients (volumes and weights are merged) | "None of the recipes could be used. …" |

Each tool has a name, a description and a JSON schema for its arguments. Errors are returned to the model
as the tool result, with a hint about what to do next, so it can fix its own call.

## How the loop works (`RecipeSnap/agent.js`)

1. The user's query goes to the model together with the tool schemas.
2. If the model asks for tools, the extension runs them and appends **the model's reply, the tool calls and
   the tool results** to the conversation.
3. The **whole conversation** is sent again, and this repeats (max 10 model calls) until the model answers
   without asking for a tool.
4. A follow-up question in the same chat carries everything before it: Query 1 → reply → tool call → result →
   Query 2 → …

It uses the providers' native tool calling: Gemini `functionCall` / `functionResponse` and Claude `tool_use` /
`tool_result`. The side panel shows each step as it happens: 💭 model reasoning, 🔧 tool call with arguments,
📦 tool result, ✅ final answer, plus the number of model calls, tokens and cost.

## Examples

Full logs (conversation, tool calls, results and the raw message history) are in [`logs/`](logs/).

| # | Task given to the agent | Model | Tools the agent used (in order) | Model calls | Result | Log |
|---|---|---|---|---|---|---|
| 1 | "Scale the saved pancake recipe to 8 servings" | Gemini Flash | `search_saved_recipes` → `scale_recipe` | 3 | Found "Classic Pancakes" (serves 4), scaled ×2: 3 cups flour, 7 tsp baking powder, 2 1/2 cups milk… | [agent-log-scale_serving.md](logs/agent-log-scale_serving.md) |
| 2 | "I'm cooking my saved pancakes for 10 people and the lemon bars for 16. Create a shopping list" | Gemini Flash | `search_saved_recipes` → `build_shopping_list` | 3 | One merged list: 6 cups flour, 2 1/8 cups sugar, 1 1/2 cups butter, 7 eggs, 3 1/8 cups milk, 8 3/4 tsp baking powder, 5/8 tsp salt, 2 lemons | [agent-log-shopping_list.md](logs/agent-log-shopping_list.md) |
| 3 | "Which of my saved recipes use butter? If I make each one for 6 people, how many grams of butter is that in total?" | Gemini Flash | `search_saved_recipes` → `scale_recipe` ×2 → `convert_to_metric` ×2 → `build_shopping_list` → `convert_to_metric` | 8 | Lemon bars 3/8 cup ≈ 85.1 g + pancakes 4 1/2 tbsp ≈ 63.9 g = **149.0 g** (see note) | [agent-log-calculate_butter.md](logs/agent-log-calculate_butter.md) |

Across the three runs the agent used 4 of the 5 tools; `get_page_recipe` is used when the task is about the recipe on the open tab.

**What the logs show**
- **Multi-step planning:** in example 3 the agent searched, scaled each recipe, converted each amount, then cross-checked with `build_shopping_list`: 8 model calls, each carrying the full history.
- **No guessed numbers:** every quantity in the final answers comes from a tool result.
- **Note on example 3:** the agent's headline total was 151.3 g, from converting the shopping list's rounded "2/3 cup". The exact total is 0.656 cup = 149.0 g, which the agent also gave by adding the two per-recipe results. Rounding quantities to cook-friendly fractions before converting them loses a little accuracy.

## Run it

1. `chrome://extensions` → Developer mode → **Load unpacked** → choose the `RecipeSnap` folder.
2. Click the RecipeSnap icon → ⚙ → paste a Gemini and/or Anthropic API key.
3. Click **🤖 Agent** in the popup to open the side panel. Click **Add 3 sample saved recipes** and
   **Allow reading any recipe page** once.
4. Pick a model, click an example (or type a task), and press **Run**. Use **⬇ Log** to save the log.
