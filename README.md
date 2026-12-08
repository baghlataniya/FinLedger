# FinLedger

FinLedger is a Node.js payment API foundation using Express, PostgreSQL, Redis,
Kafka (Redpanda), Prometheus, and Grafana.

## Run locally

```sh
export JWT_SECRET="$(openssl rand -base64 32)"
export POSTGRES_PASSWORD="$(openssl rand -hex 16)"
docker compose up --build
```

The API listens on `http://localhost:3000`; PostgreSQL migrations run at
startup. Health and readiness checks are available at `/healthz` and `/readyz`.
Prometheus is available at `http://localhost:9090`, and Grafana at
`http://localhost:3001` (default login `admin` / `admin`).

Compose requires both secrets to be set and does not provide production
defaults. Keep them private and rotate them according to your deployment
policy.

## Transfers

`POST /api/transfers` requires an HS256 JWT whose `sub` is the source account
owner and whose `role` is `customer` or `admin`. Tokens must use issuer
`finledger` and audience `finledger-api`. The service expects an upstream
trusted identity provider to issue these tokens; it does not provide sign-up
or token-issuance endpoints.

Send a unique `Idempotency-Key` header and a JSON body:

```json
{
  "fromAccountId": "95e17074-d5af-4a08-97f8-050d40592152",
  "toAccountId": "27b21f67-0db9-4c72-8570-df92e6247f19",
  "amountMinor": 1250,
  "currency": "USD"
}
```

Amounts are positive integer minor units. PostgreSQL transactions lock accounts
in a stable order, reject overspending and currency mismatches, update balances,
write equal debit/credit ledger entries, persist the idempotent response, and
enqueue the `payment.settled` event atomically. The outbox worker publishes
events with retries and a circuit breaker. KafkaJS is configured with a list
of brokers via `KAFKA_BROKERS`; consumers should deduplicate by event ID because
outbox delivery is at least once.

## Tests

```sh
npm ci
npm test
```

The unit tests cover transfer transaction sequencing and failure behavior,
authentication and RBAC, rate-limit middleware behavior, and
retry/circuit-breaker behavior. They do not replace integration tests against
live PostgreSQL, Redis, or Kafka.
