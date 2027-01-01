# rajibs-studio
Ai Stuck Studio
AI Stack Studio 1.0 build plan
A new product built to your blueprint: one API in front of OpenAI, Anthropic and Google Gemini, with the developer's own keys, explicit fallback, budgets that cannot be overspent, and a request log. It lives at a new hostname and takes nothing from the old site.
Settled

|           | Decision                | Why                                                                                                     |
| --------- | ----------------------- | ------------------------------------------------------------------------------------------------------- |
| Dashboard | studio.rajibsai.com     | Unused today, and it matches the product name and your one-word site names.                             |
| API       | api.studio.rajibsai.com | The api.name pattern you asked for. See Hostnames and certificates below for how it gets a certificate. |
| Old site  | Left exactly as it is   | stack.rajibsai.com keeps running. No accounts, data, redirects or cutover.                              |

Launch test
A developer connects their own OpenAI and Gemini keys, sets a primary and a fallback model, sends requests through one endpoint, sees the fallback answer when the primary fails, and reads the usage and cost afterwards. 1.0 ships when this works on the new hostnames with real keys.
What I need from you
The rest of the blueprint. Your message stops partway through section 8.
Google Cloud deploy access, or you run the deploy commands I prepare. I have none from here.
Test keys for OpenAI, Anthropic and Gemini with low spend caps, added as secrets.
Paddle sandbox credentials, and the plan prices and limits. Teams are not in 1.0, so I suggest launching with Free and Pro only.
Milestones
In build order. Each one ends with a check that either passes or does not.

|     | Milestone                              | What gets built                                                                                                                                                                                                                                                                                                                                             | Done when                                                                                                                                                                                                                                    |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0  | Foundation                             | New codebase on a fresh branch; the old app's code stays untouched on main. pnpm with a committed lockfile, Node 24, strict TypeScript, Fastify, Drizzle migrations, a Dockerfile that installs from the lockfile, and GitHub Actions running typecheck, lint, build and tests against a real Postgres.                                                     | CI is green on a service that answers GET /v1/health, and the same commit builds the same image twice.                                                                                                                                       |
| M1  | Accounts and tenancy                   | Sign-in, users, workspaces, members, projects, project API keys (random, shown once, stored as hashes), and an append-only audit log. Every query path carries workspace and project ownership.                                                                                                                                                             | A test suite calls every endpoint with another tenant's IDs and is refused every time.                                                                                                                                                       |
| M2  | Provider registry and credential vault | Provider and model tables seeded from the official OpenAI, Anthropic and Gemini docs, each row with capabilities, price, lifecycle state, source link and the date it was checked. Credential validation and model listing for all three. Envelope-encrypted storage with Cloud KMS, status and error classes, rotation, revocation and project assignment. | Real keys for all three providers validate, bad and revoked keys are classified correctly, and a test that scans every API response and log line finds no key material.                                                                      |
| M3  | Unified gateway                        | POST /v1/chat/completions without streaming, authenticated by project API key, with request and response normalisation and provider error normalisation for all three adapters. GET /v1/models and GET /v1/providers.                                                                                                                                       | One request body works against all three providers, including through the official OpenAI SDK pointed at our base URL, and one shared contract test suite passes for each adapter.                                                           |
| M4  | Routing and fallback                   | Route policies (primary, ordered fallbacks, timeout, maximum attempts, retry conditions), the blueprint's failure classification, bounded backoff that honours Retry-After, a circuit breaker and concurrency cap per provider, and a decision log for every attempt.                                                                                       | Fault-injection tests cover every row of the failure table: no fallback on invalid credentials, invalid requests or an exceeded budget, and no second attempt after a timeout unless the policy allows it.                                   |
| M5  | Usage, budgets and rate limits         | Money as integer micro-USD. The estimate, reserve, execute, reconcile, release-or-retain lifecycle. Daily and monthly budgets per project, rate limits, idempotency keys, and GET /v1/usage, /v1/budgets and /v1/requests. Background jobs expire stale reservations and roll up usage.                                                                     | 200 concurrent requests against a budget that fits 20 run exactly 20 with zero overspend, a replayed idempotency key produces one usage record, and a timed-out request keeps its reservation.                                               |
| M6  | Dashboard                              | Dark developer console: Overview, Projects, Providers and models, Credentials, Routes, Test console, Requests, Usage and budgets, API keys, Docs, Billing, Settings. Each screen is built with the backend milestone it belongs to; this milestone finishes the shell and the overview.                                                                     | Every screen shows live data with loading, empty and error states, works at 360 px wide, and the whole connect-to-monitor journey can be done without leaving the UI.                                                                        |
| M7  | Billing and plans                      | Paddle subscriptions, webhook verification with replay protection, plan limits enforced on the server (projects, requests per month, log retention), account export and deletion, and a minimal read-only admin view.                                                                                                                                       | A sandbox checkout upgrades the plan, a replayed webhook changes nothing, and the gateway refuses requests past the plan limit.                                                                                                              |
| M8  | Developer integration                  | API reference generated from the route schemas, a quickstart, curl, TypeScript and Python examples, an environment template, and an integration health check.                                                                                                                                                                                               | CI runs every published example against a local gateway with stubbed providers and they all pass.                                                                                                                                            |
| M9  | Hardening and launch                   | OpenTelemetry traces and metrics, redaction tests, a load test that measures gateway overhead, graceful shutdown, readiness probes, Cloudflare firewall and rate rules, a security review, then the deploy to studio.rajibsai.com and api.studio.rajibsai.com.                                                                                              | On the new hostnames, with real OpenAI and Gemini keys: connect both, set a primary and a fallback, send requests through one endpoint, force the primary to fail and see the fallback answer, then see the usage and cost in the dashboard. |

Where the plan settles what the blueprint leaves open

| Topic            | Blueprint                                                        | Plan                                                                                                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Request shape    | Unified chat-completion interface                                | Compatible with OpenAI Chat Completions, so existing SDKs work by changing the base URL and key.                                                                                                                         |
| Choosing a route | Routes have names; the request example only shows a model        | The model field takes either provider/model for a direct call or route/name for a routing policy.                                                                                                                        |
| Redis            | Listed in the stack, then advised against                        | No Redis in 1.0. Rate limits and budgets are enforced in Postgres in the same transaction as the reservation.                                                                                                            |
| Actual cost      | Distinguish estimated from provider-reported actual cost         | The three providers return token counts per request, not a dollar amount. 1.0 reconciles to the reported tokens priced from our table and labels it estimated. Billed cost from provider billing APIs is left for later. |
| Listing models   | listModels() takes no credentials                                | It takes credentials. The registry is our curated catalogue; the live list shows what a given key can reach.                                                                                                             |
| Timeouts         | Network failure falls back; ambiguous requests should not        | A failure before the request is sent can fall back. A timeout after it is sent keeps the reservation and does not fall back unless the policy opts in.                                                                   |
| Test step        | Compare provider responses; comparison playground is release 1.1 | 1.0 has a single-request test console. Side-by-side comparison waits for 1.1.                                                                                                                                            |
| Streaming        | After the first release                                          | A request with stream set to true gets a clear error in 1.0.                                                                                                                                                             |
| Sign-in          | Registration and authentication                                  | Firebase Auth for sign-in, reusing the existing Firebase project. Postgres holds everything else; Firestore is not used.                                                                                                 |
| Request content  | Redacted diagnostic information                                  | Prompts and responses are not stored. Logs hold metadata only: model, tokens, latency, status, route decisions.                                                                                                          |
| Teams            | Team collaboration is release 1.2                                | The schema has workspaces and members from the start. The 1.0 UI is single-owner.                                                                                                                                        |

Dashboard design, from your four screenshots
Dark-first, with a left sidebar.

| Screenshot | Used for                      | What I take from it                                                                                                                                                                            |
| ---------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Metriqual  | Overview page                 | Four KPI cards (requests, estimated cost, average latency, error rate), a request volume and cost chart, cost by model, and a recent requests table. This is the 1.0 overview almost as drawn. |
| AgentField | Shell, Providers, Credentials | Left sidebar in named groups, a status strip in the top bar, and a card per provider that shows Connect or Manage.                                                                             |
| Nerve      | Palette, alerts, budgets      | Dark surface with a small fixed set of accent colours, an event feed with severity tags for provider incidents and budget warnings, and progress bars for budget use.                          |
| Orden      | Not in 1.0                    | The node graph is the visual routing editor, which the blueprint puts in release 1.2. In 1.0 a route is a form with an ordered fallback list.                                                  |

Sidebar groups: Build (Overview, Projects, Providers, Credentials, Routes, Test console), Observe (Requests, Usage and budgets), Integrate (API keys, Docs), Account (Billing, Settings).
Hostnames and certificates
studio.rajibsai.com is one level below the domain, so your existing free Cloudflare certificate covers it. It points at Cloud Run the same way stack.rajibsai.com does today.
api.studio.rajibsai.com is two levels below, which the free certificate does not cover. I plan to attach it as a Cloudflare Workers custom domain. Cloudflare issues a certificate for a custom domain at no charge, which is how your thirteen other sites got theirs. A small Worker there forwards each request to Cloud Run.
The trade-off
The Worker adds one hop at the edge, and the Workers free plan has a daily request cap, so the API needs the paid Workers plan before real traffic. The alternative is Cloudflare's paid Advanced Certificate Manager add-on, which covers the hostname with no Worker in the path. I could not read your account's subscriptions, so I do not know whether you already have it.
Architecture
A modular monolith in one container on Cloud Run, with the module layout from section 4.3 of the blueprint. The React dashboard and the gateway ship in the same image and answer on both hostnames. They can be split into two services later without changing the code boundaries.
Postgres is the only data store, with the fifteen tables from section 6. The gateway never holds a database connection while it waits on a provider.
Provider adapters implement one shared interface, and the gateway only talks to that interface. Adding a fourth provider means adding one adapter and its registry rows.
The old site
Nothing about stack.rajibsai.com changes. Its Cloud Run service, its Cloudflare Worker, its database and its two open pull requests are left alone, and no account or data is copied across. The new product gets its own Cloud Run service and its own database.
Five small, tested pieces of the old code match the blueprint, so I copy them into the new codebase instead of rewriting them. Nothing else is reused.

| Piece                                                | Old file                               | Goes into        |
| ---------------------------------------------------- | -------------------------------------- | ---------------- |
| Envelope encryption with Cloud KMS                   | server/providers/kms.ts                | Credential vault |
| Secret redaction for logs and errors                 | server/providers/redaction.ts          | Observability    |
| Provider circuit breaker                             | server/providers/gateway.ts            | Routing          |
| Paddle signature check and webhook replay protection | server/billing.ts                      | Billing          |
| Cloud Run manifest validator                         | scripts/validate-cloud-run-manifest.ts | Deploy checks    |

Costs and limits to know about
Always-on instance
The blueprint's targets of 99.9% availability and gateway overhead under 150 ms at p95 need at least one Cloud Run instance kept warm, because a service that scales to zero makes the first request after an idle spell wait for a cold start. That is a fixed monthly cost.
Database
I plan a separate database on your existing Cloud SQL instance, to avoid paying for a second instance. The repo's runbook describes that instance as the smallest shared tier with a 50-connection cap, which the new product shares with the old site for as long as the old site keeps running. It is enough to launch and has to grow before real traffic.
Circuit breaker state
Breaker state lives in each instance in 1.0, so two instances can disagree for a few seconds about whether a provider is down. Budgets and rate limits are not affected: those are enforced in the database.

## Development

Milestone M0 (Foundation) is in place: a Fastify server that answers `GET /v1/health`, a migration runner, a dashboard shell, a container image and CI. Nothing from M1 onwards is built yet.

### Requirements

- Node 24 (the exact version is in `.node-version`)
- pnpm, through Corepack: `corepack enable`
- PostgreSQL 16

### Setup

```bash
corepack enable
pnpm install

# One-time: a role that may create databases, and two databases.
sudo -u postgres psql \
  -c "CREATE ROLE studio LOGIN PASSWORD 'studio' CREATEDB" \
  -c "CREATE DATABASE studio_dev OWNER studio" \
  -c "CREATE DATABASE studio_test OWNER studio"

cp .env.example .env
pnpm db:migrate
```

### Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | API on port 8080, restarting on change. Node runs the TypeScript sources directly. |
| `pnpm dev:web` | Dashboard on port 5173, proxying `/v1` and `/health` to the API. |
| `pnpm test` | Tests, against the real Postgres at `TEST_DATABASE_URL`. |
| `pnpm typecheck` | TypeScript, server and dashboard. |
| `pnpm lint` | ESLint. |
| `pnpm build` | Server to `dist/`, dashboard to `web/dist/`. |
| `pnpm start` | Runs the built server, which also serves the built dashboard. |
| `pnpm db:generate` | Writes a SQL migration from changes to `src/shared/db/schema.ts`. |
| `pnpm db:migrate` | Applies pending migrations. The server never migrates on boot. |
| `scripts/check-image-reproducible.sh` | Builds the image twice from scratch and compares the digests. |

### Endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /v1/health` | Public health document. 200 when the database answers, 503 when it does not. |
| `GET /health/live` | Liveness probe. Does not touch the database. |
| `GET /health/ready` | Readiness probe. 503 when the database is down or shutdown has started. |

Every error is JSON in one shape: `{"error": {"message", "type", "param", "code"}}`. Every response carries an `x-request-id` header that matches the `reqId` in the logs.

### Layout

```
src/
  main.ts            process entry: config, listen, graceful shutdown
  migrate.ts         migration command
  server.ts          builds the Fastify app
  observability/     health and probe routes
  shared/            config, errors, logging, database
migrations/          SQL migrations, generated by drizzle-kit
web/                 dashboard (React, Vite, Tailwind)
test/                tests and fixtures
```

### Container

```bash
docker build --build-arg GIT_COMMIT=$(git rev-parse HEAD) -t ai-stack-studio .
docker run --rm -e DATABASE_URL=... ai-stack-studio node dist/migrate.js
docker run --rm -p 8080:8080 -e DATABASE_URL=... ai-stack-studio
```

The image runs as a non-root user, listens on `PORT` (8080 by default) and shuts down cleanly on SIGTERM.
