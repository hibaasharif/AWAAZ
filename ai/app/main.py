"""Awaaz AI service (FastAPI). Interprets one voice command: audio/text -> transcript -> English -> intent JSON.

It is stateless and has no database access: the Node API decides what (if anything) happens next.
Run:  uvicorn app.main:app --port 8000      (AI_ENGINE=mock for no models)
"""
import hmac
import json
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from . import config
from .audio import AudioError, decode

engines: dict = {}


def load_engines():
    if config.ENGINE == "mock":
        from .mock import mock_intent, mock_translate
        engines.update(stt=None, translate=mock_translate, intent=mock_intent)
        return
    if config.ENGINE == "groq":
        load_groq_engines()
        return
    from .intent import LlmIntent
    from .stt import MmsStt
    from .translate import Translator
    import gc

    def load(factory, name, tries=8):
        # Windows grows a system-managed page file only after an allocation fails, so retry with a pause.
        for i in range(tries):
            try:
                return factory()
            except (MemoryError, RuntimeError, OSError) as e:
                if "memory" not in str(e).lower() and "paging file" not in str(e).lower() or i == tries - 1:
                    raise
                print(f"[ai] {name}: not enough memory yet, retrying in 15 s ({i + 1}/{tries})", flush=True)
                gc.collect(); time.sleep(15)

    t0 = time.perf_counter()
    # Speech-to-text first: it is loaded in float32 (~4 GB) and shrunk to 8-bit, so that peak comes while nothing
    # else is loaded. Translation is next for the same reason (float32, then bfloat16).
    stt = load(MmsStt, "speech-to-text"); gc.collect()
    tr = load(Translator, "translation"); gc.collect()
    llm = load(LlmIntent, "intent")
    engines.update(stt=stt.transcribe, translate=tr.translate, intent=llm.extract, load_seconds=round(time.perf_counter() - t0, 1))


def load_groq_engines():
    """Groq for Urdu, Punjabi, Pashto and Sindhi; the local MMS + Marian models for Balochi, loaded on first use."""
    import threading
    from .groq_engine import AiError, GroqEngine

    groq = GroqEngine()
    local: dict = {}
    lock = threading.Lock()

    def balochi(kind: str):
        with lock:
            if kind not in local:
                try:
                    if kind == "stt":
                        from .stt import MmsStt
                        local[kind] = MmsStt(quantize=True)   # 8-bit: about 1.3 GB
                    else:
                        from .translate import Translator
                        local[kind] = Translator()            # loads only the small Balochi model when used
                except (ImportError, RuntimeError, OSError) as e:   # torch not installed, models not downloaded, no memory
                    raise AiError("LOCAL_MODELS_MISSING", f"Balochi needs the local models, which could not be loaded: {e}"[:300], 503) from e
            return local[kind]

    def stt(samples, lang):
        return groq.transcribe(samples, lang) if lang in config.GROQ_LANGUAGES else balochi("stt").transcribe(samples, lang)

    def translate(text, lang):
        return groq.translate(text, lang) if lang in config.GROQ_LANGUAGES else balochi("mt").translate(text, lang)

    engines.update(stt=stt, translate=translate, intent=groq.extract, load_seconds=0)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_engines()
    yield


app = FastAPI(title="Awaaz AI service", version="1.0.0", lifespan=lifespan)


def check_token(token: str | None):
    if config.INTERNAL_TOKEN and not hmac.compare_digest(token or "", config.INTERNAL_TOKEN):
        raise HTTPException(401, {"code": "UNAUTHORIZED", "message": "Missing or wrong internal token"})


@app.exception_handler(AudioError)
async def audio_error(_req: Request, e: AudioError):
    return JSONResponse({"error": {"code": e.code, "message": e.message}}, status_code=e.status)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "engine": config.ENGINE,
        "ready": bool(engines),
        "sttAvailable": engines.get("stt") is not None,
        "groqLanguages": sorted(config.GROQ_LANGUAGES) if config.ENGINE == "groq" else [],
    }


@app.get("/v1/info")
def info(x_internal_token: str | None = Header(default=None)):
    check_token(x_internal_token)
    return {
        "engine": config.ENGINE,
        "languages": config.LANGUAGES,
        "models": {k: {"revision": v["revision"], "license": v["license"]} for k, v in config.MODELS.items()},
        "limits": {"maxAudioBytes": config.MAX_AUDIO_BYTES, "maxAudioSeconds": config.MAX_AUDIO_SECONDS},
        "loadSeconds": engines.get("load_seconds"),
    }


@app.post("/v1/interpret")
async def interpret(
    language: str = Form(...),
    text: str | None = Form(default=None, max_length=500),
    english: str | None = Form(default=None, max_length=500),
    context: str | None = Form(default=None, max_length=8000),
    audio: UploadFile | None = File(default=None),
    x_internal_token: str | None = Header(default=None),
):
    check_token(x_internal_token)
    lang = config.LANGUAGES.get(language)
    if not lang:
        raise HTTPException(422, {"code": "LANGUAGE_UNKNOWN", "message": f"Unknown language {language}"})
    if not lang["supported"]:
        raise HTTPException(422, {"code": "LANGUAGE_UNSUPPORTED", "message": f"{lang['name']} is not supported yet", "note": lang.get("note")})
    ctx = None
    if context:
        try:
            ctx = json.loads(context)
        except json.JSONDecodeError as e:
            raise HTTPException(422, {"code": "CONTEXT_INVALID", "message": "context must be JSON"}) from e

    timings: dict[str, int] = {}
    models: dict[str, str] = {}
    result: dict = {"language": language, "audioSeconds": None, "transcript": None, "transcriptDisplay": None, "sttConfidence": None}
    t = time.perf_counter()

    # Stage 1: speech-to-text (or text injection)
    if english is not None:
        result.update(transcript=english, transcriptDisplay=english, sttConfidence=1.0, input="english")
    elif text is not None:
        result.update(transcript=text, transcriptDisplay=text, sttConfidence=1.0, input="text")
    elif audio is not None:
        if engines.get("stt") is None:
            raise HTTPException(422, {"code": "AUDIO_NOT_AVAILABLE_IN_MOCK", "message": "The microphone needs AI_ENGINE=real or AI_ENGINE=groq. In mock mode, use Type (testing)."})
        data = await audio.read(config.MAX_AUDIO_BYTES + 1)
        samples, seconds = decode(data)
        timings["decode"] = int((time.perf_counter() - t) * 1000); t = time.perf_counter()
        stt = engines["stt"](samples, language)
        timings["stt"] = int((time.perf_counter() - t) * 1000); t = time.perf_counter()
        models["stt"] = stt["model"]
        result.update(audioSeconds=round(seconds, 2), transcript=stt["text"], transcriptDisplay=stt["display"], sttConfidence=stt["confidence"], input="audio")
        del data, samples   # audio is never written to disk and is dropped here
    else:
        raise HTTPException(422, {"code": "INPUT_MISSING", "message": "Send audio, text or english"})

    # Stage 2: translation to English
    if english is not None:
        result["english"] = english
    else:
        tr = engines["translate"](result["transcript"] or "", language)
        timings["translate"] = int((time.perf_counter() - t) * 1000); t = time.perf_counter()
        models["translate"] = tr["model"]
        result["english"] = tr["english"]

    # Stage 3: intent extraction (Stage 4, strict validation, happens in the Node API)
    if result["english"]:
        it = engines["intent"](result["english"], ctx)
        timings["intent"] = int((time.perf_counter() - t) * 1000)
        models["intent"] = it["model"]
        result["intent"] = it["intent"]
    else:
        result["intent"] = None
    result.update(models=models, timingsMs=timings, engine=config.ENGINE)
    return result


@app.post("/v1/transcribe")
async def transcribe(
    language: str = Form(...),
    audio: UploadFile = File(...),
    x_internal_token: str | None = Header(default=None),
):
    """Stage 1 only: used for the spoken business name during onboarding (no translation, no intent)."""
    check_token(x_internal_token)
    lang = config.LANGUAGES.get(language)
    if not lang or not lang["supported"]:
        raise HTTPException(422, {"code": "LANGUAGE_UNSUPPORTED", "message": f"{language} is not supported"})
    if engines.get("stt") is None:
        raise HTTPException(422, {"code": "AUDIO_NOT_AVAILABLE_IN_MOCK", "message": "The microphone needs AI_ENGINE=real or AI_ENGINE=groq. In mock mode, use Type (testing)."})
    t = time.perf_counter()
    data = await audio.read(config.MAX_AUDIO_BYTES + 1)
    samples, seconds = decode(data)
    stt = engines["stt"](samples, language)
    del data, samples
    return {"language": language, "audioSeconds": round(seconds, 2), "transcript": stt["text"], "transcriptDisplay": stt["display"],
            "sttConfidence": stt["confidence"], "model": stt["model"], "ms": int((time.perf_counter() - t) * 1000)}
