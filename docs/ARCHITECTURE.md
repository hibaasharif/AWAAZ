# Awaaz Business — Architecture (Phase 2 design)

Status: design baseline, 2026-12-16. Diagrams are drawn from this document (`docs/report/architecture_diagrams`).
Anything marked **VERIFY** is an assumption to be tested before it is written into the report as fact.

## 1. Shape of the system

```
 Browser (Next.js)  ──REST/JSON──►  API (Node 22, Express 5, modular monolith) ──► MongoDB
        ▲                │  ▲                     │        │                 └──► Redis (cache)
        └──Socket.IO─────┘  │                     │        └── Kafka producer
                            │                     ▼
                      Workers (same Node codebase, separate processes):
                        pipeline-worker   (group: awaaz-pipeline)   → calls AI service over HTTP
                        executor-worker   (group: awaaz-executor)
                        notification-worker (group: awaaz-notify)
                        audit-worker      (group: awaaz-audit)
                        cache-invalidator (group: awaaz-cache)
                            │
                            ▼
                     AI service (Python, FastAPI): /stt, /translate, /interpret, /pipeline
                     Mode = real | mock (mock = text injection, no models)
```

Why this shape (viva notes):
* **Modular monolith**: one Node codebase, one deployable image, modules with clear folders. Workers run the same code with a different entry point (`node dist/workers/executor.js`). This gives Kafka consumer groups without the cost of real microservices.
* **AI behind HTTP**: the Node side only knows a `SpeechPipelineClient` interface. The Python service can be swapped without touching business logic.
* **API-first**: the web app has no business rules; everything goes through the REST + Socket.IO API.

## 2. Node modules (`api/src/modules/*`)

| Module | Responsibility |
|---|---|
| `auth` | OTP request/verify, JWT access + refresh (rotation), `OtpSender` interface (`ConsoleOtpSender` now, SMS later) |
| `tenancy` | Mongoose tenant plugin, `AsyncLocalStorage` tenant context, fail-closed guard |
| `businesses` | onboarding (language, spoken business name) |
| `customers`, `suppliers`, `products`, `inventory`, `invoices`, `payments`, `purchases`, `expenses`, `reminders` | domain CRUD + rules |
| `reports` | aggregations (daily sales, dues, best customer, inventory, daily summary) + Redis cache |
| `voice` | audio upload, voice command records, pending actions, confirm/cancel |
| `actions` | **action catalogue**: JSON Schemas (Ajv, strict), `resolve()` (names → ids, ambiguity), `execute()` per action |
| `notifications` | in-app notifications, Socket.IO delivery |
| `audit` | audit log writes |
| `platform` | config, logger (pino, request id, phone masking), Kafka, Redis, Socket.IO, errors, health |

## 3. Multi-tenancy (one place, fail closed)

1. `authenticate` middleware verifies the JWT (algorithm pinned HS256, issuer, audience, expiry). Payload: `sub` (userId), `role` (`owner` | `customer`), `tid` (businessId, owners only).
2. `tenantContext` middleware puts `{tenantId}` into `AsyncLocalStorage` — taken **only** from the verified token. Any `tenantId`/`businessId` in body, query or headers is ignored (and stripped by validation schemas).
3. Mongoose **tenant plugin** on every tenant-owned schema: adds `tenantId` (required, indexed), and on `find*`, `count*`, `update*`, `delete*`, `aggregate` and `save` injects/checks the tenant from context. **No context → throws `TenantContextMissing`** (fail closed). Worker code runs `runWithTenant(event.tenantId, fn)` using the tenant id carried in the Kafka message key/payload.
4. Uniqueness per tenant: compound unique indexes, e.g. `{tenantId:1, invoiceNumber:1}`, `{tenantId:1, phone:1}` on customers.
5. Customers are global *people* (a `users` row with role `customer`, keyed by phone). Their access is a cross-tenant read limited to records where `customer.phone == their verified phone`, implemented through a separate, explicit `customerScope` query helper (not by disabling the plugin globally).

## 4. Collections

`businesses, users, otpRecords, refreshTokens, customers, suppliers, products, inventoryTransactions, invoices, payments, purchases, expenses, reminders, voiceCommands, pendingActions, notifications, auditLogs, processedEvents`

Key indexes (EXPLAIN evidence planned for the starred ones):
* `otpRecords {phone:1}` + TTL on `expiresAt`
* `customers {tenantId:1, phone:1}` unique (partial, phone exists), `{tenantId:1, nameNormalized:1}` ★
* `products {tenantId:1, nameNormalized:1}` unique
* `invoices {tenantId:1, invoiceNumber:1}` unique, `{tenantId:1, createdAt:-1}` ★, `{tenantId:1, status:1, balance:1}` ★, `{customerPhone:1, createdAt:-1}` (customer portal) ★
* `payments {tenantId:1, invoiceId:1}`, `{tenantId:1, receivedAt:-1}`
* `pendingActions` TTL on `expiresAt` (pending actions expire), `{tenantId:1, voiceCommandId:1}`
* `processedEvents {consumerGroup:1, eventId:1}` unique (idempotency) + TTL 7 days
* `notifications {recipientPhone:1, createdAt:-1}`

Invoice numbers: atomic per-tenant counter (`businesses.invoiceSeq` via `findOneAndUpdate $inc`) → `INV-000123`.
Invoice list avoids N+1: one query with `$lookup` (or a single `customers.find({_id:{$in}})` batch), never a query per invoice.

## 5. Voice command lifecycle

```
POST /api/v1/voice/commands (multipart audio ≤ 2 MB, ≤ 30 s, audio/webm|ogg|wav)   [or POST /api/v1/voice/commands/text in mock mode]
  → voiceCommands{status:'received'} → Kafka voice.command.received  → socket: 'listening→understanding'
pipeline-worker: AI /pipeline  → {transcript, transcriptConfidence, english, actions[]}
  → Ajv validates every action against the catalogue (unknown action ⇒ rejected, never executed)
  → resolve(): look up customers/products; missing field ⇒ clarification; 2+ matches ⇒ choice list
  → pendingActions (expires in 5 min) → raw audio deleted (retention policy)
  → Kafka command.interpreted → socket 'ready_to_confirm'
Owner taps Confirm: POST /api/v1/voice/pending/:id/confirm  → Kafka command.confirmed
executor-worker: re-validates schema, checks not expired / not already executed, executes in a Mongo transaction
  → Kafka domain events (invoice.created, payment.recorded, stock.changed, reminder.sent, ...) → socket 'done'
notification-worker → notifications collection + socket to customer room
audit-worker → auditLogs (every topic)
cache-invalidator → DEL dashboard keys for the tenant
```

Read-only questions ("how much did I sell today?") do not change data, so they are answered directly from MongoDB after validation without a confirmation step; they are still logged. Mixed sentences produce one pending item per business-changing action plus immediate answers.

Kafka down ⇒ the voice endpoint returns `503 VOICE_UNAVAILABLE` with a clear message; all other REST routes do not depend on Kafka.

## 6. Kafka

| Topic | Key | Producer | Consumer groups |
|---|---|---|---|
| `voice.command.received` | tenantId | API | awaaz-pipeline, awaaz-audit |
| `command.interpreted` | tenantId | pipeline-worker | awaaz-audit |
| `command.confirmed` | tenantId | API | awaaz-executor, awaaz-audit |
| `domain.events` (types: invoice.created, payment.recorded, ...) | tenantId | executor / REST services | awaaz-notify, awaaz-audit, awaaz-cache |
| `awaaz.dlq` | tenantId | any consumer after 3 retries | (inspected via admin endpoint / audit) |

Envelope: `{eventId (uuid), type, tenantId, requestId, occurredAt, version:1, payload}`. No phone numbers or names in logs; payloads carry ids.
Idempotency: insert into `processedEvents` (unique on group+eventId) before handling; duplicate key ⇒ skip.
Retry: up to 3 attempts with backoff inside the consumer, then publish to `awaaz.dlq` with the error.

## 7. Redis

* `t:{tenantId}:dash:today:{yyyy-mm-dd}` — today's sales total + count, TTL 5 min
* `t:{tenantId}:dash:dues` — pending dues total + top debtors, TTL 5 min
* `otp:rl:{phoneHash}` / rate-limit store (falls back to in-memory if Redis is down)
* Response header `X-Cache: HIT|MISS` and `X-Cache-Ms` for evidence. Redis errors ⇒ log + compute from MongoDB.

## 8. Socket.IO

Handshake authenticates the JWT. The server joins rooms itself: owner → `tenant:{tid}:owner`; customer → `customer:{phoneHash}`. No `join` event accepts a client-supplied room or tenant. Events: `command.status`, `dashboard.updated`, `notification.new`.

## 9. AI service (Python, FastAPI) — candidate models, VERIFY before use

| Stage | Primary candidate | Notes |
|---|---|---|
| STT | `faster-whisper` (MIT) with Whisper `small`/`medium` (MIT) for ur, pa, ps, sd | CPU int8. Whisper has no Balochi or Saraiki. |
| STT fallback | Meta MMS `facebook/mms-1b-all` (CC-BY-NC 4.0) | **VERIFY** whether Saraiki (skr) and Balochi (bcc/bgp) adapters exist |
| Translation | NLLB-200 distilled 600M (`facebook/nllb-200-distilled-600M`, CC-BY-NC 4.0) via CTranslate2 | urd_Arab, pbt_Arab, snd_Arab confirmed; **VERIFY** Punjabi Shahmukhi (pnb_Arab?) and Balochi/Saraiki |
| Intent extraction | Ollama + `qwen2.5:3b-instruct` (Apache-2.0) with a JSON-schema constrained `format` | runs on CPU; output is still re-validated by Node/Ajv |
| Mock mode | deterministic rule-based interpreter + text injection | no GPU/internet needed; used by tests |

Licences, exact versions and evaluation results go into the report only after the models are actually run.

## 10. Action catalogue (all must be implemented end to end)

Change actions (need confirmation): `customer.create`, `customer.update`, `supplier.create`, `product.create`, `product.update`, `stock.add`, `stock.reduce`, `stock.adjust`, `invoice.create`, `invoice.discount`, `payment.record`, `reminder.send`, `purchase.record`, `expense.record`.
Query actions (read-only, answered directly): `customer.search`, `supplier.search`, `product.search`, `invoice.search`, `invoice.get`, `report.daily_sales`, `report.pending_dues`, `report.best_customer`, `report.inventory`, `report.daily_summary`.
Non-executable outcomes: `clarify` (missing field), `unsupported` ("I cannot do this yet", logged), `unrelated`, `low_confidence` (ask to repeat).
Corrections ("no, make it 6,000") are resolved by the interpreter into the final value within one utterance; a follow-up utterance while a pending action exists is interpreted with that action as context and replaces it.

The full JSON Schemas live in `api/src/modules/actions/schemas/*.json` (single source of truth, also exported to the report and served at `GET /api/v1/actions/catalogue`).

## 11. REST API (v1, all JSON, prefix `/api/v1`)

Auth: `POST /auth/otp/request`, `POST /auth/otp/verify`, `POST /auth/refresh`, `POST /auth/logout`, `GET /me`
Onboarding: `PUT /business/language`, `POST /business/name` (audio or mock text)
Owner: CRUD for `/customers`, `/suppliers`, `/products`, `/inventory/transactions`, `/invoices`, `/payments`, `/purchases`, `/expenses`, `/reminders`; `/reports/*`; `/dashboard/summary`
Voice: `POST /voice/commands`, `POST /voice/commands/text` (mock), `GET /voice/commands`, `POST /voice/pending/:id/confirm|cancel|choose`
Customer: `GET /portal/invoices`, `/portal/payments`, `/portal/reminders`, `/portal/notifications`
Ops: `GET /health`, `GET /ready`, `GET /metrics` (Prometheus format), OpenAPI at `/api/docs`
