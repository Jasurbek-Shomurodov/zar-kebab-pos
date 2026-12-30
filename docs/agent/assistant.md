# AI Assistant

Read this guide for the `/admin/assistant` chat page, its data tools, Excel exports, and model providers. It is built on the shared `hoggish-assistant` library (latest GitHub release tag, refreshed before every build by `scripts/update-hoggish-assistant.cjs`), also used by Game Club Finance.

## Entry points

- Page: `src/pages/AdminAssistant.jsx` (library `useAssistantChat` + `AssistantMarkdown`; route in `src/App.jsx`, drawer in `src/components/UnifiedSidebar.jsx`). Header: answering model (`chat.model`), free quota; footer: context use (`chat.context`).
- Endpoint: `api/assistant/index.js` — `GET` quota, `POST` streamed answer (NDJSON). One Vercel function on purpose: the Hobby plan allows 12 (`tests/telegramSalaryMessages.test.js` counts them).
- Handler: `api/assistant/_lib/assistant.js` (`createZarAssistant`: authorize, provider, tools, quota store; dependencies injectable for tests). `node.js` bridges Node to the library's Web handler.
- Tools: `api/assistant/_lib/tools.js`; data: `api/assistant/_lib/loaders.js`; shared, browser-safe: `src/lib/assistant/`
- Migration: `migrations/251_ai_assistant.sql`
- Tests: `tests/assistant.test.js`

## Access and data

- `assistant` is a Team page feature; owners with a null list get it. `251` extends `profiles_feature_access_valid`; `tests/permissions.test.js` keeps it equal to `FEATURE_KEYS`.
- `authorize` takes the bearer token, builds a Supabase client acting as the caller (anon key + their token), checks `auth.getUser()` and an active profile with `assistant`. Every tool reads through that client, so RLS and RPC checks apply.
- Datasets follow the caller's other features (`allowedDatasets`): Accounting gives `summary`, `daily`, `categories`, `expenses`; Financial analysis adds `monthly`; Reports gives `dish_sales`. Payroll ledgers, recipes and per-product costs are never offered.
- Datasets reuse page loaders and math (`loadReportsAccountingBundle`, `getAccountingPageSummaryFromOrderSummary`, `loadAccountingMonthlyCashflow`, `loadAccountingDailyIncome` with `321`, `buildDailySpending`, `get_reports_dish_sales`). Never download orders for a dataset: it is slow, and downloaded orders carry no costs, so cost of sales reads as 0. No assistant-only money math.
- Periods resolve against the Tashkent date: at most 366 days, or 92 for `daily` and `dish_sales`.
- Stored keys are translated through `createAssistantLabels` (`src/lib/assistant/labels.js`): categories, payment methods, metrics and system-written expense descriptions (`expenseDescriptionLabel`: salary payments, bazaar purchases, `Order: …`). Typed notes stay as written.
- Tools are read-only. The browser keeps the chat. The language travels in the `x-assistant-lang` header, so switching it never resets the chat.

## Outside agents (MCP)

- `/api/mcp` is an MCP server for ChatGPT, Claude Code and other agents: `api/assistant/_lib/mcp.js`, served by the assistant function through `vercel.json` rewrites (`?mcp=server|metadata`), so the function count stays at 12. Tests: `tests/agentMcp.test.js`.
- Agents follow Team access: each tool belongs to a Team permission and is registered only when the account can open that page; RLS and RPC checks decide again. A new permission needs a reader or an explicit "none" (`tests/agentMcp.test.js`).
- One tool writes (owner's request 2026-12-30): `add_bazaar_purchase` (`bazaarEntry.js`, `325`, `tests/agentBazaarEntry.test.js`) for Bazaar editors: preview, then `confirmed: true` with the preview's `previewCode` (HMAC of the same details); adds, never edits. The request key hashes the details, so repeats never save twice. It sends the Investor image; `added_via` names the agent. `326` caps an account at 10 purchases and 30M UZS per 24 h. Any other write needs the owner's decision.
- Owners list and disconnect agents in Settings (`AgentConnections.jsx`, `326`).
- Tools: `get_data` (datasets above; salaries only as a total), `get_salaries` (`payrollData.js`: pay, rates, fines, balances, history), `get_sales_report`, `get_financial_analysis` (`reportData.js`, owner profit included), `get_menu`, `get_stock` (`menuData.js`), and `pageData.js` for the rest: tables, paid orders, loyalty, bazaar, ingredients, inventory, tech cards, team, audit, settings. Phone numbers, emails, card tokens and order notes (guest addresses) stay out.
- Load limits: `agentLimits.js` allows 30 questions a minute per account and 3 reads at a time per server instance; every tool goes through `guarded`. `maxSubscriptions: 0` refuses held-open listen streams (they keep the function running).
- Sign-in: Supabase's OAuth server, consent page `src/pages/AgentAccess.jsx` at `/oauth/consent`. Accepted: an OAuth token (`client_id` claim) of any active staff account (`canConnectAgent`), normally the person's own; no `assistant` feature needed. Approvals go only to Claude, ChatGPT or localhost (`isKnownAgentAddress` in `src/lib/agentAccess.js`).
- The account itself can usually write. `319` is what blocks writes: PostgREST's pre-request function makes every request with an agent token read-only, except `325`'s one function. `agent_token_is_read_only` proves it per request; without `319` agents get 403. It also refuses an agent token without the `x-agent-gateway` secret only `mcp.js` sends (derived from the service role key, hash self-registered), so a token cannot read around the tools; `/api/assistant` refuses agent tokens, and so does every other endpoint (`getBearerToken`): they use the service role, which `319` does not limit, so never read the authorization header directly. Realtime skips PostgREST: a table added to the publication with money, staff or customer data needs the `agents_only_through_gateway` policy (`324`: `restaurant_tables`). Only one `pgrst.db_pre_request` can exist: extend `restrict_agent_tokens`, keep it fast, since every REST request runs it.
- Setup, in this order: apply `319`; then Supabase Auth's OAuth server with dynamic registration and path `/oauth/consent` (done 2026-12-28). Signing out of the POS also disconnects the account's agents. Agent address: `https://admin.zarkebab.uz/api/mcp`.

## Providers

- `providerFromEnv`: `ASSISTANT_PROVIDER=gemini` with Zar Kebab's own `GEMINI_API_KEY` (free chain, own quota), or `anthropic` with `ANTHROPIC_API_KEY`. Keys live in Vercel env and `.env.local` only.
- The library walks the free Gemini chain on 429/404/5xx. No per-model timeout: a silent model stalls the answer until `maxDuration` (120 s).
