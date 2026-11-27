# What changed (simple summary)

## 1. Both agents now choose their own tools
Each agent is a LangGraph loop: think → call tools → read results → think again → reply.

- **Intake Agent** tools: `search_catalog`, `update_order_draft`.
  - Vague request ("kuch gift chahiye, 3000 tak") → it saves the budget and searches the catalog by itself, then suggests products.
  - Out of stock or over budget → it searches for alternatives in the same category.
- **Fulfillment Agent** tools: `list_at_risk_orders`, `get_order`, `create_alert` (monitoring) and `get_order`, `list_orders` (questions).
  - For each late order it decides the action (expedite production, prioritize shipping, contact customer, check with team) and writes a draft message for the customer.
  - For questions it reads the database; without an order ID it asks for one instead of guessing.

## 2. Safety stays in code
- Tools check their inputs. Prices and stock always come from the database.
- Agents cannot create orders or change order status. The customer presses Confirm; the seller moves stages.
- `create_alert` refuses an alert if the stored times do not show that problem.

## 3. Two modes
- **Offline demo** (no API key): a rule-based planner plays the "brain" in the same loop. Labelled in the UI. Not an LLM.
- **Live** (`AGENT_MODE=llm` in `.env`): a real LLM with tool calling.

## 4. Evaluation now matches the proposal
- New `datasets/messy.json` (15 hand-written messy messages) and `datasets/status_queries.json` (10 questions).
- Measures agent vs single-prompt baseline, alert decisions, and status query accuracy.
- Run `npm.cmd run evaluate -- --live` with an API key to get the LLM and baseline numbers. Offline numbers are NOT LLM numbers.

## 5. UI
- "Agent steps" box shows which tools the agent used for each message.
- Alerts show the recommended action and a draft customer message.
- Fulfillment page shows the agent's answer to your question.

## Files
New: `src/tools.js`, `src/llm.js`, `src/planners.js`, `WHAT_CHANGED.md`, `datasets/messy.json`, `datasets/status_queries.json`.
Changed: `src/agents.js`, `src/store.js`, `src/server.js`, `src/extraction.js`, `scripts/*`, `public/*`, `test/system.test.js`, docs.

## Update 27 Nov 2026
- Offline agent now understands typos like "busgt", "total … 2000", a quantity at the start ("2, …"), "x2", and dates like "in 3 days", "3 din", "next week".
- If it really can't understand a message, it says so and shows an example, instead of repeating the same questions.
