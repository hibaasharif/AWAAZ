# Failure handling (2026-12-16 13:47 UTC)

## Redis stopped

| Request | HTTP | Result |
|---|---|---|
| GET /dashboard/summary | 200 | ok cache=BYPASS/BYPASS, sales=120100 |
| GET /invoices | 200 | ok  |
| GET /dashboard/summary after restart | 200 | ok cache=MISS |

## Kafka stopped

| Request | HTTP | Result |
|---|---|---|
| POST /voice/commands (text) | 503 | VOICE_UNAVAILABLE  |
| POST /customers | 201 | ok  |
| POST /invoices | 201 | ok  |
| GET /dashboard/summary | 200 | ok  |
| POST /voice/commands after Kafka restart (API reconnected) | 202 | ok  |

Domain events from operations done while Kafka was down are not replayed (publishing is best-effort after commit); the data itself is in MongoDB and the dashboard cache expires by TTL. An outbox table would close this gap (future work).
