# Dashboard cache HIT/MISS (vitest run 2026-12-23T00:33:06.624Z)

Times are measured inside the API (Server-Timing header), local Redis 7.4 and MongoDB 8 in Docker.

| Request | X-Cache | Sales tile ms | Dues tile ms |
|---|---|---|---|
| first request | sales=MISS, dues=MISS | 18.34 | 18.69 |
| second request | sales=HIT, dues=HIT | 2.79 | 2.59 |
| after payment.recorded event | sales=MISS, dues=MISS | 11.45 | 11.81 |
| repeat | sales=HIT, dues=HIT | 2.39 | 2.21 |
| Redis unavailable | sales=BYPASS, dues=BYPASS | 6.54 | 6.82 |
