# Awaaz Business

Voice-first bookkeeping for small shops in Pakistan. The owner speaks a command in Urdu, Punjabi,
Pashto, Balochi or Sindhi, the system turns it into strict, validated actions, the owner confirms
on screen, and the bill, payment or stock change is recorded. Customers see their bills, payments
and reminders in a portal with live notifications.

CSC337 Advanced Web Technologies semester project, COMSATS University Islamabad.
The full report is `docs/report/Awaaz_AWT_Project_Report.docx`.

## Architecture in one paragraph

`web` (Next.js, React, TypeScript, Tailwind, TanStack Query) talks to `api` (Node 22,
Express 5, Socket.IO, Mongoose) over REST and a WebSocket. The API is a modular monolith: it owns
authentication (phone + OTP, JWT), tenant isolation, validation, business rules and execution.
Voice commands flow through Kafka (`voice.command.received` → pipeline worker → `command.interpreted`
→ owner confirms → `command.confirmed` → executor → `domain.events` → notification, audit, cache and
realtime consumers; failures go to `awaaz.dlq`). `ai` (Python FastAPI) only does speech-to-text,
translation and intent extraction; it never touches the database. MongoDB (replica set, for
transactions) stores the data, Redis caches the dashboard tiles.

## Quick start (Docker, one command)

Requirements: Docker Desktop.

```powershell
copy .env.example .env      # then put random 32+ character values in JWT_SECRET, OTP_SECRET, AI_SERVICE_TOKEN
docker compose up -d --build
```

Open http://localhost:3000.

* Log in as **دکاندار (Shop owner)** with any mobile number. SMS is simulated: the 6-digit code is
  printed in the API log: `docker compose logs -f api`.
* The AI service starts in **mock mode** (no models, no GPU, no internet). Use **Type (testing)** on
  the dashboard and write a command in English, for example:
  * `New customer Bilal 03211234567`
  * `Bilal bought 3 kg rice for 900 and he paid 400`
  * `How much money is pending?`
  * `Give Bilal 100 rupees discount`
* Press **ٹھیک ہے (Confirm)**. Nothing changes before confirmation.
* Log in as **گاہک (Customer)** with the customer's phone number to see the portal and live notifications.

Real models (about 6 GB RAM, CPU, models downloaded once to `.cache/huggingface`):

```powershell
ai\.venv\Scripts\python.exe ai\scripts\download_models.py
$env:AI_ENGINE='real'; docker compose up -d --build ai
```


## Real speech (microphone)

By default the AI service runs in mock mode (typed commands only). To use the microphone with the real
models (MMS speech-to-text, NLLB translation, Qwen intent), run:

```powershell
powershell -ExecutionPolicy Bypass -File D:\Awaaz\scripts\start-speech.ps1
```

It starts MongoDB, Redis and Kafka, then the AI service on Windows in a separate window (port 8100), then the
API and website pointed at it. The script is safe to run again: it never starts a second copy of the models.
Low-memory mode: speech-to-text uses 8-bit weights and translation bfloat16, so the AI fits in about 7 GB next
to Docker. (Plain bfloat16 speech-to-text was about 20x slower on this laptop's CPU, which has no native
bfloat16.) Close other heavy programs first. Loading takes 2-3 minutes; a spoken command then takes about 15 s.
To go back to mock mode: close the AI window and run `docker compose up -d`.

## Speech with Groq (free tier, light on memory)

Instead of loading the models on this computer, the AI service can call Groq's free tier: Whisper large-v3 for
speech-to-text, gpt-oss-20b for translation and gpt-oss-120b for intent. Balochi still uses the local models (Whisper has no
Balochi); they load only when a Balochi command first arrives.

1. Create a free key at https://console.groq.com (no card needed).
2. Add two lines to `D:\Awaaz\.env`:
   ```
   AI_ENGINE=groq
   GROQ_API_KEY=<your key>
   ```
3. Start everything (the first build takes a few minutes):
   ```powershell
   cd D:\Awaaz; docker compose up -d --build --wait
   ```
4. Open http://localhost:3000 and use the microphone. A command takes a few seconds.

Free tier (measured December 2026): 100 requests a day and 8,000 tokens a minute per model, so about 100
commands a day. Short per-minute limits are waited out automatically; if the daily quota is used up, the owner
sees "the free limit of the online speech service is used up". To go back: set `AI_ENGINE=mock` (or remove the line) and run step 3 again.

## Development without Docker for the apps

```powershell
docker compose up -d mongo redis kafka
cd api; npm install; npm run dev          # http://localhost:4000
ai\run.ps1 -Mock                      # or ai\run.ps1 for real models
cd web; npm install; npm run dev          # http://localhost:3000
```

## Tests

```powershell
cd api; npm test                          # Vitest + Supertest (unit, API, tenant isolation, Kafka, Redis, Socket.IO)
cd ai; .venv\Scripts\python.exe -m pytest
cd web; npx playwright test               # end to end, needs the stack running
```

Evidence (JUnit files, evaluation tables, ZAP reports, screenshots) is in `docs/report/`.

## Layout

| Path | What |
|---|---|
| `api` | REST API, Socket.IO, Kafka producers/consumers, business modules |
| `web` | Owner app (voice-first, native script, RTL) and customer portal |
| `ai` | FastAPI: speech-to-text, translation, intent. Engines: local models (MMS, NLLB / Marian, Qwen2.5-1.5B), Groq free tier, or mock |
| `shared` | Intent JSON schema generated from the action catalogue |
| `docs` | Report, diagrams, design system, storage notes, development log, traceability matrix |
| `scripts` | `start-speech.ps1`: start everything with the real speech models |
| `data` | Uploaded audio while it is processed (deleted afterwards; not in Git) |

## Licences of the AI models

facebook/mms-1b-all and facebook/nllb-200-distilled-600M are CC-BY-NC-4.0 (non-commercial use only,
which this academic project is). Qwen/Qwen2.5-1.5B-Instruct and shehzadkhalid04/balochi-english-v2
are Apache-2.0. Exact revisions are pinned in `ai/models_lock.json`.
