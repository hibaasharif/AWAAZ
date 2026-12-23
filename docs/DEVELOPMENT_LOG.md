# Development Log — Awaaz Business

Newest entries at the bottom. Each entry: date, phase, what was done, decisions, problems.

## 2026-12-16 — Phase 1: Environment and setup

* Read the assignment (`docs/report/references/AWT_Semester_Project_Description.pdf`, 5 pages, 50 marks).
* Audited the machine; results in `docs/STORAGE_CONFIGURATION.md`.
  * C: has 6.46 GB free (more than the < 500 MB expected, but still tight); D: has 124 GB.
  * Docker is not installed. An 84 GB leftover folder `D:\docker data\DockerDesktopVMM` exists and is left untouched.
  * No CUDA GPU, so all AI models run on the CPU.
* Downloaded the Dribbble design reference to `docs/design/dribbble_reference.png` (3200×2400) and analysed it (see `docs/design/DESIGN_SYSTEM.md`).
* Created the folder structure under `D:\Awaaz`.
* Set user environment variables `PIP_CACHE_DIR`, `HF_HOME`, `TORCH_HOME` and `PLAYWRIGHT_BROWSERS_PATH` to folders under `D:\Awaaz\.cache`. npm cache was already `D:\npm-cache`.
* **Decision (user):** install Docker Desktop with the program on `D:\Programs\Docker` and the disk image on `D:\docker data`. The user runs the installer because it needs UAC approval.
* Wrote `docs/ARCHITECTURE.md` (modules, tenancy, collections and indexes, voice lifecycle, Kafka topics and groups, Redis keys, Socket.IO rooms, candidate AI models, action catalogue, REST contract) and `docs/REQUIREMENTS_TRACEABILITY.md` (every assignment item has an ID).
* Model research: NLLB-200 covers Urdu, Pashto and Sindhi. Support for Balochi and Saraiki in MMS/NLLB was **not confirmed** by search, so it will be tested programmatically in Phase 5 before any claim.
* Report pipeline: `docs/report/build/build_report.js` (npm `docx` 9) generates `Awaaz_AWT_Project_Report.docx`. Microsoft Word (COM) then updates the TOC and exports a PDF preview. Missing figures and sections render as orange `[PENDING …]` markers, never fake content. First build: 15 A4 pages.
* Tooling venv `D:\Awaaz\.tools\venv` (PyMuPDF) for rendering PDF pages to PNG.

## 2026-12-16 — Docker and infrastructure
* User installed Docker Desktop 29.10.1 (engine Docker VMM) with the disk image on `D:\docker image`. Program files went to C: (3.22 GB) — recorded in STORAGE_CONFIGURATION.md.
* `docker-compose.yml` at the project root: MongoDB 8.0 (single-node replica set `rs0`, for transactions), Redis 7.4 (no persistence, 128 MB LRU), Apache Kafka 3.9.1 (KRaft, no ZooKeeper; listeners `kafka:9092` for containers and `localhost:29092` for host processes; auto-create topics off). All three healthy after ~40 s; evidence in `docs/report/test_evidence/phase1_infra_up.txt`.
* Mongo connection strings use `directConnection=true` because the replica-set member is advertised as `localhost:27017`.

## 2026-12-16 — Phase 2: diagrams
* Portable draw.io desktop v32.8.8 (official jgraph release, signed by draw.io Ltd) unpacked to `D:\Awaaz\.tools\drawio` — nothing installed on C:.
* `docs/report/architecture_diagrams/gen_diagrams.py` generates 8 editable `.drawio` files (component, frontend/backend, voice pipeline, voice sequence, Kafka flow, data model, multi-tenant auth, deployment); `export.ps1` renders PNG (2×) + SVG. Several layouts were corrected after visual review (edges crossing boxes, clipped entity fields).
* The diagrams show the **designed** system; they will be re-checked against the implementation in Phase 9.
* `docs/report/build/render.ps1` = build docx → Word updates TOC/fields → PDF preview. Report now 17 pages with Figures 1–8.

## 2026-12-16 — Phase 3: backend foundation
* New Git repository at `D:\Awaaz` (branch `main`, nothing committed yet); `.gitignore` excludes `.env`, caches, tooling, node_modules.
* `apps/api`: Express 5 + TypeScript 7 + Mongoose 8 + zod 3 + pino. Node modules on D:. esbuild's postinstall script left blocked (not needed: its binary ships as a platform package).
* Platform: env config validated at start-up (refuses to start without 32-char secrets), AsyncLocalStorage request context, request id (`X-Request-Id`), structured logs with phone redaction/masking, single error shape, helmet (strict CSP, `useDefaults:false`), CORS allow-list, per-IP and per-phone rate limits (Redis with in-memory fallback), `/health` and `/ready`.
* Tenancy: `tenantPlugin` (query/update/delete/count/aggregate filter, stamp on validate, fail closed, cross-tenant filter/update refused, bulkWrite and estimatedDocumentCount refused, customer scope by verified phone).
  * Bug found by tests: Mongoose validates `required` before `pre('save')`, so stamping moved to `pre('validate')`.
  * Pitfall documented: a Mongoose query created inside a tenant context but awaited outside it fails closed (lazy execution) — services must await inside the request.
* Decision: Mongoose `sanitizeFilter` not used (it would break service-built `$regex`/`$in`); injection prevented by zod (primitives only) + Express 5 simple query parser; covered by a test.
* Auth: HMAC-hashed 6-digit OTP (5 min, 5 attempts, single use, 3 per phone/10 min), `OtpSender` interface (console/memory/SMS placeholder), HS256 JWT with pinned algorithm/iss/aud, opaque rotating refresh tokens with reuse detection, RBAC middleware, onboarding (language then name).
* Customers module (model/service/routes) added early to exercise isolation over real routes; data model has no `balanceDue` (dues are computed from invoices) — diagram to be updated in Phase 9.
* Tests: 52/52 passing (unit 24, API 28) incl. 7 tenant-isolation checks. Manual smoke test against the running server: OTP printed to console masked, login, `/me`. Evidence in `docs/report/test_evidence/`.
* Report: sections 4.1, 5.1–5.3 and 6.5 written from the implemented code; test table read from JUnit XML. Fixed a report build fault (a `code()` block array was nested; the body is now flattened). 20 pages.

## 2026-12-16 — Phase 4: business features
* Modules: suppliers, products + inventory transactions, invoices, payments, purchases, expenses, reminders, reports, dashboard. Logic in services (plain inputs) so the voice executor (Phase 5) reuses it.
* Rules: whole-rupee integers; per-business atomic invoice counter (INV-000001); invoice + stock + counter in one MongoDB transaction (verified rollback); conditional `$inc` prevents overselling; payments allocated FIFO with OVERPAYMENT/NO_DUES refusals; discount on "last bill" capped by balance; unknown price → 422 PRICE_REQUIRED (voice layer will ask); reminders only when something is due, simulated in-app.
* Reports: daily sales, pending dues ($facet for top list + total), best customers (today/week/month/all), inventory (low stock, stock value), daily summary, dashboard summary. Days are Pakistan days (UTC+5).
* Domain events published through a pluggable publisher (in-memory now; Kafka in Phase 6; best-effort so REST keeps working without a broker).
* Invoice list is one aggregation with a tenant-matched `$lookup`; a test captures DB commands and asserts exactly `invoices.aggregate` (no N+1).
* Index review: `{tenantId,status,balance}` replaced by `{tenantId,balance}` (dues query has no status) and `{tenantId,status,date}`. `scripts/explain.ts` seeds 20,000 invoices/20 tenants and compares COLLSCAN vs index for 6 queries → `performance_evidence/explain.{json,md}`.
* Tests: 88/88 (added catalogue 9, sales 24, isolation checks 8–10). Report: 4.6, 4.7 and 6.2 written; 24 pages.

## 2026-12-16 — Phase 5: voice and AI pipeline
* **Language support checked from model metadata** (`services/ai/scripts/check_languages.py` → `references/language_support.json`): MMS-1b-all has adapters for Urdu, Punjabi (Gurmukhi), Pashto, Southern Balochi and Sindhi, not Saraiki; Whisper lacks Balochi and Saraiki; NLLB-200 lacks Balochi, Saraiki and Shahmukhi. Hub search found a community Balochi→English Marian model (Apache-2.0) and only non-commercial/unlicensed Saraiki models. Decision: ur, pa, ps, sd, bal supported; Saraiki documented as unsupported.
* **AI service** (`services/ai`, FastAPI): MMS-1b-all (STT, adapter per language, CTC confidence), NLLB-200-distilled-600M / Marian (MT), Qwen2.5-1.5B-Instruct (intent). Audio decoded in memory with PyAV; size, duration (measured, not declared), silence checks. Internal shared-secret header. Mock engine (phrasebook + rule parser) for no-model runs. 33 pytest tests.
* **Catalogue as the single source of truth**: `apps/api/src/modules/voice/catalogue.ts` generates the JSON Schema (`packages/contracts/intent.schema.json`) used for the AI prompt, the strict structural validation and per-field business validation. 26 action types (14 changes, 10 queries, 2 non-executable).
* **Pipeline** (`modules/voice`): upload → `voice.command.received` → worker (AI call, audio deleted in `finally`, strict validation, resolver) → needs_repeat / needs_clarification / needs_choice / rejected / answered / awaiting_confirmation → atomic confirm → `command.confirmed` → executor calls the same services as REST. In-process bus with Kafka topic and group names; Phase 6 swaps in Kafka.
* **Problems and fixes**: (1) the prebuilt `llama-cpp-python` wheel crashed with an illegal-instruction error (AVX-512 build; the i7-1255U has AVX2 only). Downloading the official llama.cpp binary was not permitted in this session, so the LLM now runs in PyTorch (`Qwen/Qwen2.5-1.5B-Instruct`) with a cached prompt prefix; grammar-constrained decoding was dropped and the API's strict validation remains the guard. (2) A test showed `k in defs` accepts `"__proto__"`; fixed with `Object.hasOwn`. (3) Memory: the Windows pagefile is on the nearly full C: drive, so only about 3.3 GB more can be committed while Docker's VM holds 2.7 GB. Qwen in FP32 (about 6 GB) failed with out-of-memory, so it is loaded in bfloat16 (about 3.1 GB). Evaluations run one at a time.
* **Balochi translation quality**: on the AI-drafted Balochi test sentences, the Marian model keeps amounts but garbles the rest, and NLLB with Persian/Urdu source is worse. Kept Marian; quality must be judged with native-speaker recordings.
* Tests: API 170/170 (catalogue validation 26, voice 56 incl. every action by voice), AI 33/33.

### 2026-12-16 12:10 — paused for a PC restart
* Intent evaluation finished (LLM 30/40, rule-based mock 20/40); rules for "<person> bought" and empty replies added afterwards, re-run pending.
* Docker VMM crashed twice (commit memory exhausted by the FP32 model load) and was switched to WSL2 from the error dialog. Engine set back to `docker-vmm` (settings backup in `.cache/tmp/settings-store.backup.json`); the VM then hung, so the PC is being restarted.
* Next: start Docker, verify images/volumes on D:, re-run intent eval, then Phase 6 (Kafka transport, DLQ, idempotent consumers, notifications, audit, Redis cache, Socket.IO, portal API). kafkajs 2.2.4 and socket.io 4.8.4 already installed.

## 2026-12-16 — Docker engine recovery
* After the PC restart the Docker VMM VM still did not boot. Switched to the standard WSL 2 engine with both virtual disks on `D:\docker wsl` (`CustomWslDistroDir`); the empty C: distro was unregistered and its data disk moved to D:. Images re-pulled to D:; all 170 tests passed on fresh databases. Details: STORAGE_CONFIGURATION.md §4a.

## 2026-12-16 — Phase 6: Kafka, Redis, Socket.IO
* `platform/kafka.ts`: kafkajs 2.2.4 transport; topics created at start (3 partitions), tenantId message key, idempotent producer, fail-fast KAFKA_UNAVAILABLE and background reconnect. API starts without Kafka; `/ready` reports it.
* `platform/bus.ts` consume() wrapper: processedEvents idempotency, 3 attempts with exponential backoff, dead-letter topic `awaaz.dlq` (never re-dead-lettered), tenant context from the message key.
* Domain events now go through the bus (`domain.events`), published after the transaction commits.
* Consumer groups (`modules/events/consumers.ts`): awaaz-pipeline, awaaz-executor, awaaz-notifier, awaaz-audit, awaaz-cache, awaaz-realtime.
* Notifications (simulated, structured), audit log (+ GET /audit), customer portal API in the plugin's customer scope.
* Redis dashboard cache with tenant keys, event invalidation, TTL safety net, BYPASS fallback; X-Cache and Server-Timing headers.
* Socket.IO: rooms from the verified token only; command.status, business.updated, notification.
* Bug caught by a test: a test helper ran a Mongoose query outside the tenant context and the plugin refused it (same lazy-query trap as Phase 3).
* Tests: 196/196 (new: events 11, cache 5, realtime 4, Kafka integration 6 against the real broker). Evidence: performance_evidence/redis_cache.md.

### 2026-12-16 — Phases 7, 8 and 9
* **Frontend (apps/web)**: Next.js 16, React 19, Tailwind 4, TanStack Query 5, socket.io-client. Design tokens from the Dribbble reference in globals.css; shared components (Card, Button, Pill, BigNumber, MicButton, CommandCard, StatusBadge…). Pages: landing, phone+OTP login (both roles), onboarding (language in native script, spoken shop name via new STT-only endpoint POST /business/name/speech → AI /v1/transcribe), owner dashboard (mic, live command card with Confirm/Cancel/choices and countdown, Redis-backed tiles, history), bills, stock, reports, customer portal with live notifications. Owner UI is RTL in the owner's language (Noto Nastaliq/Naskh).
* **Bugs found while testing in the browser**: `needs_repeat` had no status label (looked stuck); English transcripts rendered with misplaced quotes in RTL (fixed with dir=auto + bdi); "Add new" tag on free-text bill lines was misleading (removed).
* **Docker Compose**: Dockerfiles for api (multi-stage, non-root), web (Next standalone), ai (mock by default; AI_ENGINE=real adds torch/transformers). `docker compose up -d --build` starts mongo, redis, kafka, ai, api, web — verified healthy.
* **Kafka consumer bug** (found by the E2E test): groups without a committed offset on a partition started at "latest", so events produced while a restarted consumer was still joining were skipped (notifier/cache missed an invoice). Fixed: fromBeginning=true; safe because every handler is idempotent (processedEvents) and the executor only acts on pending actions. Kafka integration test now counts only its own run's tenants.
* **Stale dev server**: `tsx watch` survived stopping its task and re-spawned on file edits, answering on [::]:4000 alongside Docker on 127.0.0.1:4000. Killed both processes; evidence re-run against Docker only.
* **Playwright E2E** (apps/web/e2e): login → onboarding → mock command → confirm → invoice (asserts nothing exists before Confirm) → customer receives the live notification and sees the bill; captures report screenshots 01–12. Passes.
* **OWASP ZAP baseline** before/after (security_evidence/). Fixed CSP, COOP/COEP/CORP, no-store on every API response. Remaining: CSP unsafe-inline (accepted, justified) and informational items. 0 FAIL both runs.
* **Load test** (autocannon, 20 connections × 15 s) and **failure handling** (Redis/Kafka stopped) — performance_evidence/load_test.md, failure_handling.md. Rate limit made configurable (RATE_LIMIT_PER_MIN) and raised only for the load run.
* API suite: 196/196 pass after all changes.

### 2026-12-16 — API crash on browser microphone upload
* Symptom: "server not reachable" after pressing the mic; the API container restarted.
* Cause: multer's `destination` callback read the tenant from AsyncLocalStorage. Browsers send the request body in later socket reads, where that context is gone, so `getContext()` was undefined and the TypeError thrown inside the stream callback killed the process. The existing test passed because its small body arrived with the headers.
* Fix (voice.routes.ts `audioUpload`): read the tenant before the upload starts, pass it to the storage callback on the request object, return an error instead of throwing, and re-enter the request context after the upload.
* Regression test: voice.test.ts streams a 200 KB body after the headers over a real socket; it fails on the old code and passes now. Suite 197/197. Checked against the rebuilt container (202, no restart).
* Mock-mode mic message now tells the user to use "Type (testing)".

### 2026-12-16 — Real speech in the running app
* The full-precision models (about 10 GB) did not fit next to Docker, VS Code and the browser; Windows grows the D: page file only after an allocation fails.
* Added AI_HALF_PRECISION (run.ps1 -Half): MMS and NLLB/Marian in bfloat16 (NLLB is loaded in float32 and converted, because loading it with dtype=bfloat16 overflows the stack in transformers' loader on Windows). Translation output was identical on the checked sentences.
* Loader now loads translation first and retries when memory is short.
* The AI service runs on Windows on port 8100; compose's AI_SERVICE_URL is overridable (host.docker.internal:8100). scripts/start-speech.ps1 starts both.
* Checked: a real Urdu FLEURS recording through the running app was transcribed (confidence 0.93), translated, and correctly rejected as unrelated to the business. AI pytest 33/33.

### 2026-12-16 evening: speech mode made usable on this laptop
* Windows keeps its page file on C: (registry asks for D:, but Windows falls back to a temporary C: file,
  TempPageFile=1; probably related to the crash-dump setting). C: cannot hold a bigger page file, so everything
  must fit in about 20 GB of committed memory.
* scripts/start-speech.ps1 rewritten: starts the databases first, never starts a second AI copy, does not start
  the mock AI container, and stops with a clear FAILED message instead of printing "Ready" after an error.
* Tried Qwen2.5-0.5B-Instruct as a smaller intent model: 19/40 correct (worse than the 20/40 rule-based mock,
  against 31/40 for 1.5B). Rejected; evidence kept in language_eval/intent_english_Qwen2.5-0.5B-Instruct.md.
  The intent model is now configurable (AI_INTENT_MODEL) but the default stays 1.5B.
* Speech-to-text in bfloat16 took 159 s for a 9.4 s clip (no native bfloat16 on the i7-1255U). Low-memory mode
  now uses dynamic int8 quantization of MMS's Linear layers (adapters and output head stay float32): 3.6-4.9 s
  per clip in all five languages, same Urdu transcript as float32. Adapter switching needed a small workaround
  (load_state_dict rejects quantized layers). Balochi translation model now loads on first use.
* End to end through Docker with a real Urdu FLEURS recording: 14 s, transcript confidence 0.928, correctly
  rejected as UNRELATED. AI pytest 33/33.

### 2026-12-19 — Simpler layout, scope clean-up
* Folders flattened: apps/api -> api, apps/web -> web, services/ai -> ai, packages/contracts -> shared.
  Empty infra/ and tests/ folders removed. Relative paths to the project root adjusted (api config, vitest,
  Playwright, AI config and scripts); Docker build contexts and the schema mount updated.
* Removed four debugging-only AI scripts (inspect_dataset, inspect_repo, find_models, smoke_real).
* Removed every mention of a future mobile app or computer-vision service (code comments, ARCHITECTURE.md,
  component diagram, report chapters 1, 2 and 7). The project is the AWT web application only.
* Bug fixed: docker-compose used ${AI_SERVICE_URL}, which Compose also reads from .env (localhost:8000 for
  running without Docker), so the API container could not reach the AI container. It now uses DOCKER_AI_URL.
* Verified: AI pytest 33/33, API Vitest 197/197, both typechecks, all containers rebuilt and healthy,
  Playwright end-to-end 1/1. Diagrams regenerated, report rebuilt (44 pages).

### 2026-12-19 — Groq engine (AI_ENGINE=groq)
* New engine ai/app/groq_engine.py: Whisper large-v3 (speech-to-text) and openai/gpt-oss-120b (translation,
  intent) on Groq's free tier, through its OpenAI-compatible API with httpx. Audio is re-encoded to WAV in memory.
  Confidence = exp(mean segment log-probability) x (1 - no-speech probability). Same intent prompt and
  catalogue as the local model; the Node API still validates the JSON.
* Balochi (not in Whisper) routes to the local MMS (8-bit) + Marian models, loaded on the first Balochi
  command. NLLB is now also loaded lazily, so groq mode does not load it at all.
* Errors: 429 -> AI_RATE_LIMITED, 401/403 -> AI_PROVIDER_AUTH, network -> AI_PROVIDER_UNREACHABLE.
  Configured model names are checked against Groq's model list at start-up.
* Docker: AI_ENGINE=groq builds the AI image with torch (for Balochi) and passes GROQ_* settings. Verified in
  the container: Balochi speech model loads in 36 s on first use, then ~2 s per clip.
* Tests: tests/test_groq_engine.py (11 tests, fake Groq server via httpx.MockTransport) and tests/conftest.py
  (forces mock mode for all tests). AI pytest 44/44.
* Not yet verified against the real Groq API: needs the user's free key.
* Live test with the user's key: Urdu FLEURS recording end to end in 5 s (local: 14 s); Whisper misheard two
  words that MMS got right. Typed commands in five languages: good translations in ~2 s, but the 6th request
  hit Groq's limit. Headers show 100 requests/day and 8,000 tokens/minute per model; the ~3,500-token intent
  prompt makes tokens/minute the binding limit. Fixes: translation on gpt-oss-20b (own quota), 429 with a reset
  under 30 s is waited out, intent falls back to gpt-oss-20b when gpt-oss-120b's daily quota is used up.
  AI pytest 47/47.
