# Release verification checklist

- [x] Backend unit and lightweight HTTP tests: 11 passed in the release preparation environment (Node 22).
- [ ] PostgreSQL integration tests: run `npm run test:integration` locally; Docker/PostgreSQL unavailable in release environment.
- [ ] Frontend build: run `npm --prefix frontend run build`; Linux dependencies were not cached in release environment.
- [ ] Register two users; confirm customer receives 403 from admin API and cannot see another user's jobs.
- [ ] Submit > ₹5,000 from customer; verify review state; administrator approves/rejects with reason; confirm audit record and event. Approval may lead to insufficient funds because the demo treasury is finite.
- [ ] Admin simulates primary outage; submit funded small payment; observe retry and secondary provider completion. Restore provider afterward.
- [ ] Simulate both provider failures; observe retries/reconcile, restore providers and retry as owner. Confirm only one ledger transfer per job.
- [ ] Stop broker, submit payment, restore broker; check unpublished events eventually publish. Duplicates are possible after ambiguous delivery.
- [ ] Open http://localhost:9090/targets and verify scrape UP; query `finledger_jobs`. Grafana http://localhost:3001 uses local datasource; change default credentials.
- [ ] Run health benchmark and record hardware, date, request count, p50/p95, status counts. Do not label as payment throughput.
- [ ] Verify deployment on a clean environment before publishing URL.
