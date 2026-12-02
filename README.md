# EcomAgent

A local multi-agent order-management web application for the Agentic AI project. Two **tool-using agents** share one SQLite database:

- **Intake Agent** talks with the customer, decides which tools to call (`search_catalog`, `update_order_draft`), suggests real products when the request is vague, out of stock or over budget, and prepares an order brief. The customer must press Confirm before an order is created.
- **Fulfillment Agent** reviews risky orders (`list_at_risk_orders`, `get_order`), decides what the seller should do, and writes alerts with a recommended action and a draft customer message (`create_alert`). It also answers order questions with read-only tools (`get_order`, `list_orders`).

Each agent is a LangGraph loop: **think → call tools → read results → think again → reply**. In live mode the LLM is the "brain"; in offline demo mode a simple rule-based planner plays that role in the same loop.

## Run

Requires Node.js 22.13 or later (tested with 22.14). Python is not required.

```powershell
npm.cmd install
npm.cmd start
```

Open **http://localhost:3000**. The app starts in offline demo mode and needs no API key. Leave the terminal running; press Ctrl+C to stop. Data persists at `data/ecomagent.sqlite` across restarts. Node 22 prints a warning because its built-in SQLite API is experimental.

## First demonstration

1. Open http://localhost:3000/seller and create the local seller password (at least 12 characters). Later visits require this password.
2. Load demo orders on the seller dashboard to see delayed-order alerts.
3. Open http://localhost:3000/shop as the customer. Customers cannot see seller actions, other customers' orders, or internal alerts.
4. Send "I need 2 custom mugs", then "budget 2000 by Friday". English queries receive English replies. Try "Mujhe 2 custom mugs chahiye" in a new conversation for Roman Urdu.
5. Confirm the order. Refresh the seller dashboard and move the order to Production. Refresh orders in the customer storefront to see the status change.
6. For a second customer identity use a different browser profile/incognito window. Tabs in the same browser share the same customer identity.

## Live language model

Copy `.env.example` to `.env`, set `AGENT_MODE=llm`, `LLM_API_KEY`, and `LLM_MODEL`, and restart. `LLM_BASE_URL` accepts a compatible chat-completions API root. The provider must support JSON object responses. Credentials stay on the server; never commit `.env`.

In live mode both agents use the model through **tool calling**: the model decides which tool to call, the server runs the tool, and the result goes back to the model until it writes the final reply (maximum 6 rounds per message). The provider must support OpenAI-style `tools` / `tool_calls` (for example OpenAI, Groq, OpenRouter, or a local server such as Ollama's OpenAI-compatible endpoint). The baseline in the evaluation also needs JSON-object responses.

Safety rules stay in server code, not in the prompt: tools validate their input; prices and stock come from the database; the order brief is rebuilt by the server from the saved draft; an order is created only when the customer presses Confirm; `create_alert` refuses an alert if the stored times do not show that risk; agents have no tool to change order status (the seller does that). HTTP 429 rate limits automatically activate a clearly labelled offline fallback; authentication and other provider errors still fail normally.

Messages and catalog/context are sent to the configured provider in live mode. Use synthetic customer data for this local project.

## Offline demo mode

Without an API key, each agent's "brain" is a rule-based planner (`src/planners.js`) that runs inside the same LangGraph loop and calls the same tools. It is clearly labelled "Offline demo" in the UI and is not an LLM. Its text understanding comes from the rule-based extractor below.

The demo extractor supports catalog names/aliases, quantities before a product (`2 custom mugs`), explicit quantity (`quantity 2`), some English/Roman Urdu number words (`teen`, `do`, `aik`…), simple plurals (`teddies`, `boxes`), total budgets (`budget 2000`, `Rs. 5000`, `under 5k`, `2 hazar`, `3000 tak`), ISO dates, English and Roman Urdu weekdays (`jumma`, `jumeraat`, `itwar`…), today/aaj, and tomorrow/kal. For corrections, repeat the field label. It is a limited rule-based demonstration, not an LLM. Inspect the preview before confirming. One product type per order is supported.

Weekdays resolve to the next occurrence; dates are interpreted at 23:59 PKT. Budget is the total order budget. A confirmed order represents the customer's requested deadline; it is not a guaranteed delivery promise. Feasibility warnings are shown by fulfillment monitoring.

## Tests and evaluation

Run `npm.cmd run evaluate:workflow -- --repeats=3` to grade Intake through order confirmation and Fulfillment with fresh SQLite state per run. The report includes outcome, required tools, unauthorized writes, approval safeguards, single-run and all-repeat pass rates, median and p95 latency, and model usage. Use `npm.cmd run evaluate:workflow -- --live --repeats=3` with provider credentials to compare against offline mode. Live fallback is disabled for this evaluation. Results are written separately as `reports/workflow-offline.*` and `reports/workflow-live.*`. Optional input and output USD-per-million-token rates in `.env` enable an estimated cost per successful run.

```powershell
npm.cmd test
npm.cmd run evaluate
# With provider credentials configured; incurs provider API usage:
npm.cmd run evaluate -- --live
```

Datasets (`npm.cmd run datasets` regenerates them):

| File | Content |
| --- | --- |
| `datasets/catalog.json` | 13 catalog products |
| `datasets/intake.json` | 36 template requests (development / heldout splits) |
| `datasets/messy.json` | 15 hand-written messy requests: slang, typos, Roman Urdu, "2 hazar", "jumma tak", "x2" |
| `datasets/fulfillment.json` | 24 order timelines (normal, delayed, deadline-sensitive) |
| `datasets/status_queries.json` | 10 order questions, including ones without an ID and an unknown ID |

The evaluation runs the **real agents** (full LangGraph loop and tools) on every case with a fixed reference clock, and saves `reports/evaluation.json` and `reports/evaluation.md`. It measures:

- Intake: field accuracy, ambiguity detection, order correctness — for the agent and (with `--live`) the single-prompt baseline, on the template splits and the messy set.
- Fulfillment: stuck and deadline-risk detection, **agent alert correctness** (right orders and kinds), customer message written when needed, and **status query accuracy**.

Offline numbers measure the rule-based planner, not an LLM. The template splits come from the same templates the rules were written for, so they are optimistic; the messy set is the fairer test. Run `--live` before presenting any LLM or baseline numbers. The datasets are small and synthetic: do not present the results as production accuracy.

The automated tests (37) cover the agent loops, tool choices (search for vague and out-of-stock requests), the guarded `create_alert` tool, status answers without guessing, the **live tool-calling path against a fake OpenAI-compatible server**, confirmation, persistence, inventory, and HTTP boundaries.

## Project map

| Location | Purpose |
| --- | --- |
| `src/agents.js` | LangGraph think → act loop; Intake and Fulfillment agents and their prompts |
| `src/tools.js` | Controlled tools for each agent, input checks (Zod) and permissions |
| `src/planners.js` | Offline rule-based "brains" used in demo mode |
| `src/llm.js` | OpenAI-compatible client with tool calling |
| `src/extraction.js` | Rule-based field extraction (demo) and JSON completion (baseline) |
| `src/store.js` | SQLite services, validation, transactions, risk rules, guarded alerts |
| `src/catalog.js` | Initial authoritative catalog |
| `src/server.js` | HTTP API, static frontend, per-session serialization, monitor |
| `public/` | Responsive operations interface |
| `datasets/`, `scripts/` | Reproducible datasets and evaluation runner |
| `test/` | Behavioral and HTTP integration tests |
| `decision.md`, `flow.md` | Decisions, code update log, and current data flow |
| `docs/architecture.md` | Tool permissions, storage, API, and limitations |

## Scope

This is a single-seller local academic demo. There is no payment, courier, WhatsApp, Instagram, or Shopify integration. It has a local seller password and browser-scoped customer ownership, and binds to loopback by default. Public deployment still requires HTTPS/proxy configuration, stronger identity/recovery and operational rate limits. It is a single-business prototype, not a multi-tenant SaaS service. The monitoring job runs only while the server is active. Do not run multiple server processes against the same database/session workload.

Future channel adapters can submit requests through the same intake service, attach a channel/customer identity, and reuse the order database and fulfillment workflow. Record every future code change and its verification in `decision.md`; keep `flow.md` aligned with behavior.

## Automatic rate-limit fallback

Keep AGENT_MODE=llm. On HTTP 429, Intake and Fulfillment switch to the existing offline planners for the remainder of that response. Both agents share a provider cooldown. Retry-After (seconds or HTTP date) determines when live calls may resume; missing/invalid headers default to 60 seconds. No .env change or restart is needed for recovery: the next request after cooldown tries the LLM. No background recovery request consumes quota.

The UI shows a rate-limit notice, offline_fallback in agent steps, and a temporary offline mode indicator. Intake chat history retains the fallback label. Domain validation, confirmation, and tool permissions still apply. Fallback can have limited understanding. Existing tool results are retained rather than restarting the request, so already completed tool actions are not replayed by the graph.

Set LLM_FALLBACK=off to disable this behavior. The evaluation command with --live always disables fallback so rule-based results cannot count as live LLM measurements. Cooldowns are process-local and reset when the server restarts. Multiple in-flight requests can encounter 429 before the shared cooldown is recorded.

## Gemini configuration (current setup)

The updated project is configured for Google's OpenAI-compatible endpoint. Get your key from https://aistudio.google.com/apikey and put it in the existing .env file locally. Do not paste it into chat or commit it.

```dotenv
AGENT_MODE=llm
LLM_API_KEY=YOUR_GOOGLE_AI_STUDIO_KEY
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
LLM_MODEL=gemini-3.5-flash-lite
```

Model IDs are exact identifiers from Google's official model catalog, not API keys or arbitrary names. gemini-3.5-flash-lite is documented with function calling and a free tier as of 2026-11-27. Account/region access and quotas can differ; check the model and quota available to your AI Studio project. No paid plan is required by the application; using a billed provider project may incur that provider's charges.

A previous Groq key cannot authenticate with Gemini: replace LLM_API_KEY yourself. Existing keys are not automatically changed or transmitted during configuration. Restart npm.cmd start after saving .env, then refresh the browser. No new dependency installation is needed.

The same compatible endpoint handles Intake tool calling, Fulfillment tool calling, and JSON evaluation. Provider continuation metadata is preserved across tool turns. Automatic HTTP 429 offline fallback remains enabled; strict --live evaluation disables it. Mock Gemini tests verify the request/response contract, not real account access. Live Gemini verification remains pending until you add a valid key.

References: https://ai.google.dev/gemini-api/docs/openai , https://ai.google.dev/gemini-api/docs/models , https://ai.google.dev/gemini-api/docs/pricing .

## Separate portals and language behavior

- / is a short project entry page linking the two experiences.
- /shop is the Gift Studio demo customer channel: catalog, conversation, confirmation, and own-order tracking. Gift Studio is a fictional example business powered by EcomAgent.
- /seller is the authenticated EcomAgent operations workspace: orders, fulfillment actions, alerts, catalog, and tool activity.
- First local seller visit creates the password; password hashes and opaque session-token hashes persist in SQLite. There is no password-recovery UI yet. Seller cookies expire after eight hours, guest customer cookies after 30 days.
- Customer sessions are anonymous browser identities, not email accounts. Clearing cookies or switching profiles loses access to previous guest orders. Two tabs in the same profile are the same customer. Account-based recovery and customer contact/address collection are future work.
- Old orders remain visible to the seller after the additive schema migration. Legacy unowned conversations/orders are not automatically exposed to a guest customer. New customer orders carry server-side ownership.
- English/Roman Urdu routing follows the latest message. Neutral short follow-ups retain the conversation language. The seller interface and internal tool labels remain English. Roman Urdu detection is heuristic; a customer can explicitly ask for English or Roman Urdu. Live replies receive a strict language instruction; offline replies use known localized templates without another API call.
- Customer confirmation messages and generated delay drafts follow the saved language. Generated delay drafts are not automatically sent externally.

See docs/product.md for product positioning, demonstration, and the integration roadmap. This prototype has HTTP browser-session APIs; it does not yet have partner API keys, webhooks, external channel adapters, or multi-business isolation.

## Delivery estimates and explicit timing approval

Intake checks feasibility using product-specific business policies in src/delivery.js. The shop prepares and delivers daily 09:00–21:00 PKT with its own in-city riders, so most gifts arrive the same day (2–8 hours). Each product has a same-day cutoff; later orders start the next morning. Courier delivery (17:00 dispatch cutoff, no Sunday) is still supported for products the seller adds with that method. Production and packing scale in batches of up to ten. Exact estimated dates are rounded to an hour. These are configurable Gift Studio assumptions, not live carrier guarantees. Capacity queues, geography and public holidays are not modeled.

Ready-made Birthday Cake takes 45 minutes of handling plus 1.5 rider hours (about 2–3 hours, same day before 18:00). Custom Birthday Cake takes 6 preparation hours plus 1.5 rider hours (about 7–8 hours, same day before 13:00, otherwise next day). The full table is in docs/delivery-profiles.md. A generic cake request asks which type. Other products have their own visible preparation/transit policies. A too-early request produces a revised PKT timing proposal. The customer must press Approve delivery time and then separately Confirm & place order. Typing yes, model text, or visiting the confirm endpoint cannot approve the proposal. A feasible future deadline keeps the usual review-and-confirm flow.

Approving timing creates no order and reserves no stock. The proposal is bound to the draft, product price/policy, revision and offer ID, and expires after 15 minutes. If it expires, send another message to refresh the estimate. Product/quantity/date changes rebuild the proposal; stale approvals are rejected. Confirmation revalidates availability, pricing, fields and timing. Original requested deadline, estimated delivery, approval timestamp and the duration snapshot persist on the order; the agreed deadline is used for risk checks.

Old orders retain their stored deadlines and legacy duration policy. Explicit seeded delayed-order demos can bypass feasibility to demonstrate alerts; ordinary customer confirmation cannot. English and Roman Urdu timing explanations are supported in both live and offline modes. The model cannot override the timing gate by promising same-day delivery.

Case-level evaluation now records timingApprovalRequired. Historical Order correctness metrics measure extracted/catalog-valid requests; they do not claim end-to-end timing approval coverage. The new delivery tests cover that workflow separately.


## Product photos and current policy profiles

All 13 catalog entries have local product photos in public/assets/products, served from the application. Both the storefront and seller catalog show the photos and delivery summaries. There is no public illustrative badge, as requested. Images use descriptive alt text, lazy loading, and fixed aspect ratios. No external image host or product-training dataset is required. See docs/assets.md for generation mode and full prompt set; docs/delivery-profiles.md lists business policy assumptions.

The original birthday-cake ID is now explicitly ready-made; custom-birthday-cake is a new entry. Existing inventory and prices are preserved while names, aliases, images and delivery metadata refresh. Existing confirmed orders keep their saved duration/calendar snapshot. New orders use the service-calendar snapshot for both ETA and fulfillment-risk checks, avoiding overnight false delay alerts.

## Payment

The Intake Agent asks the customer to choose **cash on delivery (COD)** or **bank transfer** before the order can be confirmed. Bank transfer shows the shop's account details (demo values in `src/payment.js` — replace them with the real account). COD orders become *Paid* when they are delivered; bank-transfer orders stay *Waiting for bank transfer* until the seller marks the money as received.

## Seller Assistant (third agent)

The seller workspace has a **Seller assistant** page. The seller can ask questions or give instructions in English or Roman Urdu, for example "EC-1A2B3C4D ko Packed kar do", "EC-1A2B3C4D payment received", "add product Brownie Box price 1200 stock 20 category Bakery prep 2 hours", or "set teddy bear stock to 40". It is a LangGraph tool loop like the other two agents. Read tools run at once; change tools only *prepare* a pending action. Nothing changes until the seller presses **Apply** (rules are checked again at that moment) or **Dismiss**.
