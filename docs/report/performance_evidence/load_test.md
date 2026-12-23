# Load test (2026-12-16 13:44 UTC)

autocannon, 20 concurrent connections, 15 s per endpoint, one owner tenant with 20 customers and 200 invoices.
Stack: docker compose (api, mongo, redis, kafka) on a laptop (12th Gen Intel(R) Core(TM) i7-1255U). Rate limit raised for this run only (RATE_LIMIT_PER_MIN).

| Endpoint | Requests | Req/s (avg) | p50 ms | p97.5 ms | p99 ms | Non-2xx / errors |
|---|---|---|---|---|---|---|
| GET /dashboard/summary (Redis cache) | 17108 | 1141 | 16 | 32 | 37 | 0 |
| GET /invoices?limit=20 (aggregate + $lookup) | 3526 | 235 | 82 | 124 | 140 | 0 |
| GET /reports/pending-dues | 7932 | 529 | 35 | 63 | 72 | 0 |
