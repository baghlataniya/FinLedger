# FinLedger | Distributed Payment Orchestration & Recovery Engine

A sandbox financial infrastructure portfolio project. No real funds, banks or external payment providers are connected. Node.js 22, Express, PostgreSQL, Redis, Redpanda (Kafka-compatible), React, Docker, Prometheus and Grafana.

## Architecture

```mermaid
flowchart TD
 U[React customer and admin UI] --> A[Express API]
 A --> R[Redis rate limiter]
 A --> D[(PostgreSQL: wallets, jobs, ledger, outbox)]
 W[Payment worker] --> D
 W --> P[Simulated primary and secondary routing]
 O[Outbox publisher] --> D
 O --> K[Redpanda HTTP proxy]
 M[Prometheus] --> A
 G[Grafana] --> M
```

The worker polls durable jobs with `FOR UPDATE SKIP LOCKED`, selects a simulated provider and uses a stable transfer key. Transfers use ordered wallet row locks, advisory idempotency locks and atomic debit/credit writes. Deferred SQL constraints validate matching ledger entries. A crash after transfer commit can be recovered by checking the stable transfer key. Outbox publication is at least once, not exactly once; consumers must deduplicate event IDs. Provider circuit state is in-memory and not shared across replicas. Use a single backend instance for this demo.

## Local setup (Mac/Linux, Node 22 and Docker)

For an existing installation, copy your private `.env` into this folder and preserve your existing Compose project name. Stop old Node and Vite processes first. Do not delete volumes.

```sh
COMPOSE_PROJECT_NAME=finledger-node3 bash setup.sh
npm start
```

Fresh installs can simply use `bash setup.sh`. In a second terminal: `cd frontend && npm run dev`. Open http://localhost:5173. Register a separate administrator account, then run from the root:

```sh
node --env-file=.env src/promote.js user_admin
```

Sign out and back in. Amounts in APIs are integer paise; bigint values are returned as strings. Demo funds are finite. Review threshold is above ₹5,000; above ₹500 is elevated. Approval queues a job, not a guarantee of sufficient funds. Admins cannot approve their own payments.

## API reference

| Method | Path | Access |
|---|---|---|
| GET | /health | public |
| GET | /metrics | public aggregate counts |
| GET | /api/wallets, /api/ledger | shared demo wallets |
| POST | /api/transfers | shared demo wallets; idempotency key |
| POST | /api/auth/register, /api/auth/login | public, rate limited |
| GET | /api/operations/me, /wallet, /jobs, /providers, /summary, /events (operations prefix) | bearer token |
| POST | /api/operations/fund, /jobs | bearer token + Idempotency-Key |
| POST | /api/operations/reconcile | owner only, job ID |
| GET | /api/admin/reviews, /audit, /providers | administrator |
| POST | /api/admin/review | administrator; id, decision, reason |
| POST | /api/admin/providers | administrator; name, fail boolean |

## Verification

```sh
npm test
npm run test:integration
npm --prefix frontend run build
node scripts/benchmark.mjs
```

Integration tests create a disposable schema and exercise concurrent spending, duplicate requests, rollback and ledger constraints. Use only a development database. The benchmark measures the health endpoint (not payment throughput); report actual results only. See TESTING.md for manual recovery and monitoring checks. CI runs setup, tests, frontend build and Docker image build on GitHub Actions.

## Deployment

See DEPLOYMENT.md. The Dockerfile serves the built frontend and API on one origin. No cloud accounts are provisioned. This is not production financial software: shared demo balances are intentionally mutable, JWT implementation is educational, rate limiting is basic, and provider failures are simulated. Do not expose private credentials or real financial data.
