# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev      # Start dev server (Turbopack)
npm run build    # Production build
npm run start    # Start production server
npm run lint     # Run ESLint
```

## Environment Variables

Required in `.env.local`:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — note: this project uses "publishable key", not the typical "anon key" name
- `ANTHROPIC_API_KEY` — server-only (no `NEXT_PUBLIC_` prefix), used by the chat Route Handler (`app/api/chat/route.ts`) to call Claude

Optional, for logging into the running app during UI work (e.g. screenshotting `/protected` with Playwright): `TEST_EMAIL` / `TEST_PASSWORD` in `.env.local`, a dedicated Supabase test account (not the user's real financial data). Not read by the app itself — only meant to be sourced manually when a throwaway authenticated session is needed. Clean up any periods/cards/transactions created against this account when done.

## Architecture

This is a **financial transaction management app** — a single-page app behind Supabase auth. The root (`/`) redirects authenticated users to `/protected`, others to `/auth/login`.

### Key versions (non-standard)
- **Next.js 16** — read `node_modules/next/dist/docs/` before writing Next.js code; APIs may differ from training data
- **React 19**
- **Tailwind CSS v4** — configured via `@tailwindcss/postcss`, no `tailwind.config.js`
- **Supabase SSR** — uses `supabase.auth.getClaims()` (not `getUser()`)
- **Anthropic SDK 1.x** (`@anthropic-ai/sdk`, upgraded from 0.115 on 2026-12-18) — sends API version `2026-10-21` by default, which rejects `temperature`/`top_p`/`top_k` on every Messages request (the chat route sends none — keep it that way), sends API keys as `Authorization: Bearer` instead of `X-Api-Key`, and lets a client hold only one credential (passing two of `apiKey`/`authToken`/`credentials`/`config`/`profile` throws a `TypeError`; `null` doesn't count). Migration guide: https://platform.claude.com/docs/en/api/migration-2026-10-21

### Data flow in `/protected`

```
page.tsx
  └─ PeriodManager (period-manager.tsx) — "use client", owns all state
        ├─ fetches via createPeriodService(supabaseClient, userId)
        └─ TransactionManager (transaction-manager.tsx) — pure UI, receives props + callbacks
```

`PeriodManager` is the single source of truth. It initializes `periodService` after auth and passes granular DB operation callbacks (createCard, updateTransaction, etc.) down to `TransactionManager`.

### Backend layer (`app/protected/transaction-manager/`)

| File | Role |
|------|------|
| `types.ts` | Domain types: `Period`, `CreditCard`, `Transaction` |
| `supabase.types.ts` | Auto-generated DB types — do not edit manually |
| `periodRepository.ts` | Raw Supabase queries; all operations verify `user_id` ownership before mutating |
| `periodService.ts` | Thin service wrapping repository; binds `userId` so callers don't repeat it |
| `calculations.ts` | Pure functions: `sortTransactions`, `filterTransactions`, `paginateTransactions`, `summaryRows`, `cardUsage` (per-card spend net of cashback; shared by the card panel and the chat tools), `totalsEffect` (what a transaction does to bank/savings totals) |

`updatePeriodData` in the repository uses **replacement semantics**: passing `cards`, `transactions`, or `visibleCardIds` replaces the full set for that period (upsert + delete-missing). Granular operations (`createCard`, `updateTransaction`, etc.) are preferred for single-item changes.

### Supabase DB tables
`periods`, `credit_cards`, `transactions`, `period_visible_cards` — all scoped by `user_id` on `periods`.

There is no migration tooling; schema changes are run by hand in the Supabase SQL editor, and SQL from 2026-12-27 onward is kept in `db/`. Mirror schema changes in `supabase.types.ts`. Constraints that have caused real bugs (confirmed live 2026-12-27): `transactions.description` can't be blank; a `bank` transaction must have a `bank_category` and any other method must have none (so an edit has to send explicit nulls: `updateTransaction` treats a key that is present but `undefined` as "clear it"). **Nothing in the DB maintains `periods.bank_total` / `total_savings`**: the client writes them after each transaction change (`applyTotals` in `use-transaction-form.ts`), only once the transaction itself has saved.

**Cashback** is a `bank` transaction with `bank_category = 'cashback'` and a `card_id`: it adds to the bank balance, lowers that card's spend/utilization, and is its own summary line rather than part of "Total Bank Deposits". It needs the enum value: `ALTER TYPE public.bank_transaction_category ADD VALUE IF NOT EXISTS 'cashback';`

### Supabase clients
- `lib/supabase/client.ts` — browser client (for Client Components)
- `lib/supabase/server.ts` — server client using `next/headers` cookies (for Server Components / Route Handlers)
- `lib/supabase/middleware.ts` — session refresh via `updateSession()`; unauthenticated page requests are redirected to `/auth/login`, and `/api/*` requests get a JSON 401

### UI
- `components/ui/` — shadcn/radix-ui primitives (button, dialog, input, etc.)
- `components/` root — auth forms (login, sign-up, forgot-password, update-password, logout)
- `app/protected/transaction-manager/components/` — feature-specific UI panels and dialogs

### Period lifecycle
Creating a new period calls the Postgres function `create_period_with_rollover` (`db/2026-12-27-rollover-and-checks.sql`), which creates the period, copies the current period's cards and, if its `bank_total > 0`, adds a rollover bank transaction (category `transfer`), all in one transaction. `periods.rolled_over_from` (unique) records whose balance was carried, so one balance can't be carried twice: a second attempt raises `PT409`, which `createPeriod` turns into a `UserFacingError` shown in the dialog. Deleting the newer period frees the balance again. **The SQL has to be run in Supabase before deploying app code that calls it.**

### AI chat assistant
A slide-out chat panel (`app/protected/chat/`) lets the user ask questions about their finances across *all* periods, not just the currently loaded one.

| File | Role |
|------|------|
| `app/api/chat/route.ts` | POST-only Route Handler; authenticates via `getClaims()`, builds a `periodService` bound to the authenticated user, runs Claude's Tool Runner, streams NDJSON events back |
| `app/api/chat/tools.ts` | `betaZodTool` definitions (`list_periods`, `get_period_summary`, `all_period_summaries`, `search_transactions`) — thin wrappers around `periodService`, so ownership checks in `periodRepository.ts` are inherited automatically. `all_period_summaries` returns every period's totals in one call, for comparisons and trends. `search_transactions` can filter by method, category, deposit type, date range and amount range; its `period_id` is optional — omitted, it fetches every period via `Promise.all` and searches/sorts/caps across all of them in one call (tagging each result with `periodId`/`periodName`), so the model doesn't need to enumerate periods just to search "anywhere" |
| `app/api/chat/prompt.ts` | System prompt builder |
| `app/api/chat/models.ts` | Allow-listed model picker (`CHAT_MODELS`, `ChatModelId`/`ChatModelSelection`, `isChatModelSelection`) plus the `"auto"` routing heuristic (`classifyModel`) — shared runtime data between `route.ts` (validates the client's selection, resolves "auto") and `chat-panel.tsx` (renders the picker) |
| `app/api/chat/types.ts` | Shared request/stream-event types (type-only) |
| `app/protected/chat/use-chat.ts` | Client hook: message state, streaming fetch/NDJSON parsing |
| `app/protected/chat/chat-panel.tsx` | The `Sheet`-based UI, rendered as a sibling of `TransactionManager` in `period-manager.tsx` |
| `app/protected/chat/chat-markdown.tsx` | Renders assistant messages as markdown (tables, lists, code, etc. via `react-markdown` + `remark-gfm`); user messages render as plain text |

Model: user-selectable per message via a dropdown in the chat panel footer — `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-haiku-5-5`, or `"auto"` (the default, `DEFAULT_CHAT_MODEL_SELECTION` in `models.ts`). The client's selection is only a suggestion: `route.ts` validates it via `isChatModelSelection()` and falls back to `"auto"` rather than passing an arbitrary string to the Anthropic API. When the selection is `"auto"`, `classifyModel()` (also in `models.ts`) picks a real model with a zero-latency keyword heuristic on the latest user message — no extra API call. The server always emits a `model_selected` stream event as the first thing sent (even when the selection wasn't "auto"), and the client tags the resulting assistant message with `modelUsed` **only** when the request was sent as "auto" (`chat-panel.tsx` renders "Answered by X" above that bubble) — an explicit user pick isn't re-announced since it's already visible in the dropdown. Per-model request params are gated by capability flags on each `CHAT_MODELS` entry — `supportsAdaptiveThinking` (adaptive thinking + `output_config.effort`; Haiku 4.5, the previous Haiku, 400'd on both), `supportsDynamicWebSearch` (see Web search below), and `supportsServerSideFallback` (see Refusals below). All three current models support the first two (confirmed live 2026-12-18, when the list moved from Opus 5 / Sonnet 5 / Haiku 4.5 to the 5.5 generation, and again 2026-12-27 for Opus 5.6 / Sonnet 5.6; Opus 5.6 requires 30-day data retention, which the user accepted); the flags stay so a future model with different support can be added safely — check `models.ts` and test live before adding one. New deps: `@anthropic-ai/sdk`, `zod`, `react-markdown`, `remark-gfm`. The system prompt (`prompt.ts`) scopes the assistant to this app's financial data and tells it to redirect rather than answer unrelated questions. The chatbot never receives raw transaction arrays for aggregate questions — tools return pre-aggregated summaries (via the existing `summaryRows`/`calculations.ts`) to keep token usage down; `search_transactions` is the only tool that returns line items, capped at a `limit`.

**`classifyModel()`: Haiku 5.5 by default, Sonnet 5.6 for comparisons, never Opus.** Since 2026-12-18 Auto sends every question to Haiku 5.5 unless it contains comparison / multi-period / multi-card language (`ESCALATION_SIGNALS`: "compare", "trend", "average", "closest", "utilization", "most"...) or the word "which", in which case it goes to Sonnet 5.6 (5.5 until 2026-12-27). Opus 5.6 is only a manual pick. That escalation is a deliberate safety margin, not something the eval proved necessary, because real data is messier than the eval's stand-in data. **Decided by measurement, and changes to it should be too:** the chat-routing eval (`eval/chat-routing/`, see below) ran 37 questions × 2 runs per model on stand-in data, and Haiku 5.5, Sonnet 5.5 and Opus 5.5 all answered every question correctly, including the three cases behind the old guardrails (below), follow-ups whose meaning lives in earlier turns, and multi-step arithmetic. Haiku was ~20× cheaper per question than Sonnet and fastest at the median; the new routing measured $0.013/question vs $0.045 for the old Haiku-4.5-era rules. **The full eval has not been run on Opus 5.6 / Sonnet 5.6 or the 2026-12-27 tool changes yet**, only a 16-question live spot check (all passed). Because every model scored 100%, the eval can't separate the models on harder questions. When a real question gets a wrong answer, add it to `eval/chat-routing/cases.ts` and re-run before changing the routing either way.

**History: the Haiku 4.5 guardrails this replaced.** The old router's principle was "bias conservative, not clever": every fix tightened Haiku 4.5's eligibility, each surfaced by real testing. Haiku 5.5 handled all three failure cases in the eval, so the extra Haiku gates (`HAIKU_TRIGGER_PHRASES`, `HAIKU_SAFE_TOPICS`, `GENERAL_ADVICE_SIGNALS`, `PERSONAL_REFERENCE_SIGNALS`) were removed; the comparison signals (formerly `OPUS_SIGNALS`) and the "which" guard survive as the Sonnet escalation. The lesson still applies: when a tool gains broader data or a new capability, re-check routing against the eval.

- **Round one** (comparison/multi-card questions): "which card is closest to its limit" was misrouted to Haiku 4.5 purely because it contains "limit" (a Haiku signal) and didn't match any of the period-comparison phrases in `OPUS_SIGNALS` — Haiku then hallucinated trying to compare across cards. Fix: broadened `OPUS_SIGNALS` with card-comparison language ("which card", "closest", "utilization", "maxed out"...), plus a standing guard that routes any question containing "which" to at least Sonnet, since "which X" almost always means picking one out of several regardless of which specific phrase matched.
- **Round two** (after adding `search_transactions`'s all-periods mode): the old `HAIKU_SIGNALS` let phrasing alone ("how much...") qualify a question for Haiku, but "how much did I spend on coffee?" has no pre-aggregated field to relay — it can only be answered via line items the model has to sum itself, and that's riskier now the tool can silently span every period. Fix: split into `HAIKU_TRIGGER_PHRASES` + `HAIKU_SAFE_TOPICS`, both now required — a free-text/vendor term like "coffee" or "Target" falls through to Sonnet regardless of how simple the phrasing sounds. Related fix in `prompt.ts`: any model can under-report a truncated `search_transactions` result (`totalMatches > returned`) by silently summing only what came back — the prompt now requires re-calling with a higher `limit` or caveating the answer as partial.
- **Round three** (after adding the web_search tool): a `HAIKU_SAFE_TOPICS` word is ambiguous between "what's my total savings" (safe, a stored number) and "what's a good savings rate to aim for" (needs web_search + real synthesis) — the second phrasing matched a trigger phrase and a safe topic and got routed to Haiku even though it has nothing to do with the user's own data. Fix: two more required conditions — `GENERAL_ADVICE_SIGNALS` ("good", "recommend", "should", "typical"...) is an exclusion that fires regardless of other signals, and `PERSONAL_REFERENCE_SIGNALS` ("my ", " i ", "this period"...) is a requirement, since a safe-topic question with *no* personal framing at all ("what's the current interest rate on a HYSA?") isn't about anything this app has stored either. The two are complementary: advice-signals catch generically-worded advice questions that incidentally include "my"; personal-reference catches non-personal market/rate questions that don't happen to use an advice word.

**Routing eval** (`eval/chat-routing/`): runs each question through the chat route's real code path — `createAnthropicClient()`, `buildChatTools()` over a fake `PeriodService` (`fixture.ts`: Oct–Dec 2026 stand-in data, never Supabase), `buildSystemPrompt()`, and `buildChatRequestParams()` (`app/api/chat/request-params.ts`, which `route.ts` also uses so the eval can't drift from production's request shape) — and grades answers with code, no AI judge (`harness.ts`). Expected values are computed from the fixture (`cases.ts`), never hand-typed; `CASES.md` is the readable list (`npx tsx eval/chat-routing/gen-cases-md.ts > eval/chat-routing/CASES.md`). Run a model pass with `npx tsx eval/chat-routing/run-eval.mjs --flow .claude/hillclimb/chat-routing --variant v4 --model claude-haiku-5-5 --reps 2` (v4/v5/v6 = Haiku 5.5 / Sonnet 5.6 / Opus 5.6; v1-v3 are the 2026-12-18 passes on the 5.5 models). The runner refuses to start after any harness change until a person re-runs it with `--approve-harness`; that approval is the user's to give, not an agent's. `make-auto-baseline.ts` assembles the Auto variant from the per-model passes with no extra API calls; `regrade.ts` re-grades saved answers after a grader change; `grader-selftest.ts` checks the grader offline (correct answers pass, empty or wrong ones fail). The report is built with the claude-api skill's `build-report-lite.mjs`. `.env.local` is loaded through `@next/env`, since `tsx` doesn't read it. A full 3-model, 2-run pass cost ~$9.60 on 2026-12-18.


**Web search** — `route.ts` appends Anthropic's server-side web_search tool (capped at `max_uses: 3`) to the tools array, alongside our own custom tools. Version is picked per-model, mirroring the `supportsAdaptiveThinking` pattern: `modelConfig.supportsDynamicWebSearch` (true for all three current models) selects `web_search_20260318` (dynamic filtering — better result accuracy/token efficiency) vs. the basic `web_search_20250305`. **This isn't just an optimization — confirmed live that `web_search_20260318` genuinely 400s on Haiku 4.5** (the previous Haiku; Haiku 5.5 accepts it) ("does not support programmatic tool calling... set `allowed_callers=[\"direct\"]`"), so the branch is load-bearing, not cosmetic; don't collapse it back to one shared tool type without re-checking Haiku's error. `prompt.ts` scopes web_search narrowly: only for *general* personal-finance knowledge (savings rates, budgeting rules of thumb, current rate context) that helps interpret the user's data, never to look anything up about the user, and it doesn't reopen the door to fully off-topic questions. Server-side tool invocations arrive as a `server_tool_use` content block (not `tool_use`, which is only for our own client-executed tools) — `route.ts` checks for both so the "Looking up..." indicator covers web searches too; `chat-panel.tsx` gives it a friendlier label ("Searching the web…") via `toolStatusLabel()`. Dynamic web search also streams server-side `code_execution` blocks (it filters results with code), so `isWebSearchTool()` labels those as web searching too rather than "Looking up code execution…".

**Refusals** — Opus 5.6, Sonnet 5.6 and Haiku 5.5 run safety classifiers that can decline a request: a normal HTTP 200 with `stop_reason: "refusal"` (before any output, or mid-stream after partial text), never a thrown error. For models with `supportsServerSideFallback` (Opus 5.6, Sonnet 5.6), `route.ts` sends `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta, so the API re-runs a declined request on a fallback model inside the same call. Haiku 5.5 has no server-side fallback (an explicit fallback list 400s on it). After each tool-runner turn `route.ts` checks the final message's `stop_reason`; if the whole chain still refused, it emits a `refusal` stream event, and `use-chat.ts` drops the partial assistant bubble (so it's neither shown as a complete answer nor replayed as history) and shows the message as an error. History stays text-only (the client never echoes thinking/fallback blocks), so the fallback's echo rules don't apply here.

**Claude authentication** — `app/api/chat/anthropic-client.ts`'s `createAnthropicClient()` picks between two auth paths, checked at request time (not build time), so a redeploy is enough to switch between them with no code change:
- **Workload Identity Federation (WIF)**, used in production — if `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`, and `ANTHROPIC_SERVICE_ACCOUNT_ID` are all present, the client authenticates via `new Anthropic({ apiKey: null, credentials: federationAccessTokenProvider })` — a `credentials` provider that exchanges an AWS STS-issued OIDC token (`sts:GetWebIdentityToken`, requires "Outbound web identity federation" enabled at the AWS account level) for a short-lived `sk-ant-oat01-...` token via Anthropic's `/v1/oauth/token` federation endpoint — no long-lived API key ever touches the deployed environment. `oidcFederationProvider()` (from `@anthropic-ai/sdk/lib/credentials/oidc-federation`) performs a fresh token exchange on every call by design (federation grants don't return a refresh token) — it's wrapped in a `TokenCache` (`@anthropic-ai/sdk/lib/credentials/token-cache`) so a warm Lambda reuses the cached token instead of re-exchanging on every chat message; `sts`/`tokenCache` are module-scoped for the same reason. `ANTHROPIC_WORKSPACE_ID` is optional (only needed if the federation rule spans multiple workspaces); the Terraform variable defaults to `""`, which the SDK correctly treats as omitted rather than as a literal empty workspace id. The IAM role that Amplify's SSR Lambda assumes (`aws_iam_role.amplify_compute` in `infra/amplify.tf`, wired via `compute_role_arn` on `aws_amplify_app.main`) needs only `sts:GetWebIdentityToken` — nothing else. **`apiKey: null` was load-bearing on SDK 0.x, not defensive boilerplate** — see the bug below. SDK 1.x fixed the underlying behavior (passing `credentials` stops the client reading `ANTHROPIC_API_KEY` from the env), so it's now belt-and-braces; it's still valid on 1.x since `null` doesn't count toward the one-credential limit.
- **Static API key**, local/Docker only — falls back to plain `new Anthropic()` (reads `ANTHROPIC_API_KEY` from the environment) whenever the federation vars aren't all present, which is how `.env.local` and Docker runs keep working unchanged (neither has an Amplify compute role to federate through, and the compute role's trust policy only allows `amplify.amazonaws.com` to assume it — not even an account admin can assume it locally to test WIF end-to-end). `ANTHROPIC_API_KEY` was removed from `infra/amplify.tf`/`variables.tf` once WIF was confirmed genuinely working in production (2026-08-05) — see the Claude Console for revoking the old key value once nothing else references it, since Terraform can't do that part.

**A masking bug that made WIF look done a full deploy before it actually was.** The first "successful" production test (clean response, zero errors, our own `console.log` printing `auth path: WIF`) wasn't actually using WIF at all. The Anthropic SDK's constructor silently backfills `apiKey` from `readEnv('ANTHROPIC_API_KEY')` whenever the `apiKey` constructor option is left `undefined` — and a resolved `apiKey` wins over an explicitly-passed `credentials` provider, which then never even gets consulted (confirmed directly in `node_modules/@anthropic-ai/sdk/src/client.ts`: "apiKey/authToken win over credentials/config/profile"). `ANTHROPIC_API_KEY` was still present in `.env.production` at that point (the Terraform removal hadn't shipped yet), so the client silently authenticated with the static key the whole time — our diagnostic log only reflects *our own* `hasFederationConfig` branch decision, not what the SDK actually did with it, so it confidently reported "WIF" regardless. The masking only lifted once `ANTHROPIC_API_KEY` was fully removed from the build, which forced `credentials` to actually run for the first time — immediately surfacing a real, independent problem that had been sitting there the whole time: the Federation Rule's `aws_account` claim condition was checking a claim nested under the `https://sts.amazonaws.com/` namespace, which AWS IAM Identity Center only populates for SSO-originated sessions (confirmed by decoding a real token from a personal `aws sts get-web-identity-token` call) — never present on the Amplify compute role's plain service-assumed session (`userIdentity.type: AWSService, invokedBy: amplify.amazonaws.com` in CloudTrail), so every real request failed with `match_claim_absent`. Fixed on both sides: the rule's `aws_account` condition was removed from the Claude Console (redundant anyway — the subject pattern already pins the exact role ARN, which includes the account id), and `createAnthropicClient()` now passes `apiKey: null` explicitly instead of leaving it `undefined`, so an ambient `ANTHROPIC_API_KEY` can never again silently pre-empt `credentials`. Re-verified for real afterward via the same auth-path log *plus* a matching `GetWebIdentityToken` CloudTrail event from the compute role at the same timestamp — that second check is the one that actually proves something, since the log line alone had already been shown to lie.

**Time limit:** Amplify cuts requests off at about 30 seconds and buffers the response, so an overrun would show the user nothing. `route.ts` stops itself at 27 seconds (`TIME_LIMIT_MS`), sending the partial answer plus an `error` event. The slowest production request from August to December 2026 took 24.8 seconds.

**Multi-turn streaming gotcha:** the tool runner makes one API call per turn (commentary → tool call → tool result → next turn), and `route.ts` emits a `turn_break` event between turns so the client (`use-chat.ts`) knows to insert a paragraph break rather than concatenating two turns' text with no space. That break-insertion logic **must stay outside** any `setMessages(prev => ...)` updater — React Strict Mode (on by default in this app's dev mode) invokes updater functions twice to check purity, and mutating a ref *inside* the updater causes the second (committed) call to see the ref already cleared by the first. Read/clear the ref before calling `setMessages`, not inside it.

⚠️ **Streaming doesn't work on Amplify production, by design of the platform.** `route.ts` genuinely streams its `ReadableStream` response, and this works correctly locally (`next dev`) — but AWS Amplify Hosting's `WEB_COMPUTE` platform explicitly lists "Next.js streaming" under [unsupported features](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-amplify-support.html); its Lambda-based compute buffers the entire response before returning it. In production, the chat panel's bouncing-dots/tool-indicator UI still covers the wait correctly (see the `isStreaming && !activeTool && ...` condition in `chat-panel.tsx`), but the user sees the full answer appear at once rather than token-by-token. There's no config fix for this — only options are accepting it, faking a client-side reveal, or moving off Amplify's compute (Vercel, or self-hosting the existing `Dockerfile` on a persistent-process host).

## Docker

A `Dockerfile` exists for local or self-hosted production runs. It uses the Next.js standalone output, which `next.config.ts` turns on only when `BUILD_STANDALONE=true`. The Dockerfile sets that itself. Don't set it on Amplify, where the standalone bundle breaks routing.

```bash
docker build \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=... \
  --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=... \
  -t spreadsheet-website .

docker run -p 3000:3000 -e ANTHROPIC_API_KEY=... spreadsheet-website
```

`NEXT_PUBLIC_*` vars are `--build-arg`s because they get inlined into the client bundle at build time. `ANTHROPIC_API_KEY` is server-only and read at request time by the chat Route Handler, so it's passed to `docker run` instead — never bake it into the image as a build arg. WIF is not wired up for Docker runs — outside Amplify's SSR Lambda there's no `sts:GetWebIdentityToken`-capable role to assume, so `ANTHROPIC_API_KEY` is required here regardless of production's auth path.

## Infrastructure & Deployment

### AWS infrastructure (`infra/`)
Terraform (>= 1.6, AWS provider ~> 5.0) provisions:
- **Amplify** — SSR hosting app (`WEB_COMPUTE` platform), `main` branch with auto-build on push, custom domain `finance.nikhilv.net`
- **IAM** — Amplify service role (build/CI, trust policy includes both `amplify.amazonaws.com` and `amplify.us-east-1.amazonaws.com`), plus a separate SSR compute role (`aws_iam_role.amplify_compute`, assumed by the actual SSR Lambda via `compute_role_arn` on `aws_amplify_app.main`) scoped to just `sts:GetWebIdentityToken` — this is what lets the chat route authenticate to Claude via Workload Identity Federation instead of a static key, see the "Claude authentication" note under AI chat assistant above
- **Route 53** — CNAME records for the Amplify CloudFront distribution and ACM cert verification (uses existing `nikhilv.net` hosted zone; Amplify manages the ACM cert itself)

The GitHub repo connection itself (`repository` on `aws_amplify_app.main`) is authorized via the AWS Amplify GitHub App, connected through the Console's reconnect flow — not a stored PAT. Terraform intentionally passes no `oauth_token`/`access_token`, so there's no GitHub credential to rotate or leak from this config; re-authorizing the connection (if it's ever revoked) has to happen in the Console, not via `terraform apply`.

Apply:
```bash
cd infra
terraform init
export TF_VAR_supabase_url="https://..."
export TF_VAR_supabase_publishable_key="sb_publishable_..."
export TF_VAR_anthropic_federation_rule_id="fdrl_..."     # from the Claude Console's Connect Workload wizard
export TF_VAR_anthropic_organization_id="..."             # Claude Console > Settings > Organization
export TF_VAR_anthropic_service_account_id="svac_..."     # from the Connect Workload wizard
export TF_VAR_anthropic_federation_workspace_id="wrkspc_..." # optional — omit (or leave unset) if the rule covers one workspace
terraform apply
```

### CI/CD
Pushing to `main` triggers Amplify's built-in webhook — no GitHub Actions workflow needed. Amplify reads `amplify.yml` from the repo root and injects the environment variables set in `infra/amplify.tf` at build time.

⚠️ **Amplify only exposes App-level environment variables to the build process, not to the SSR runtime** — a Next.js Route Handler reading `process.env.SOMETHING` at request time will see it as `undefined` even though it's correctly set in `infra/amplify.tf`/the console, unless it's also written into `.env.production` during the build (`amplify.yml`'s `build.commands`) — see [AWS's docs on this](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-environment-variables.html). This is already done for the four WIF vars in `amplify.yml`; **any new server-only env var added in the future needs the same treatment** or it'll silently fail in production with an error like "Could not resolve authentication method" while working fine locally. (This doesn't affect `NEXT_PUBLIC_*` vars, which are already inlined into the client bundle at build time, or Docker deployments, where `docker run -e` sets a real OS-level env var with no such gotcha.)

Note: writing a secret into `.env.production` means it ends up in Amplify's build artifacts, readable by anyone with deploy-artifact access — acceptable here since this is a single-user personal app, but worth knowing before doing the same for a more sensitive credential.
