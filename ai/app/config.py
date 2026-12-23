"""Settings from environment variables. The AI service only interprets; it never touches the database."""
import json
import os
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]          # ai
REPO = ROOT.parent if (ROOT.parent / "shared").exists() else ROOT   # D:\Awaaz (in Docker: /srv)

# Shared settings (AI_SERVICE_TOKEN, AI_ENGINE) live in the repository's .env; real environment variables win.
_env = REPO / ".env"
if _env.exists():
    for _line in _env.read_text(encoding="utf-8").splitlines():
        _k, _, _v = _line.partition("=")
        if (_k.strip() in ("AI_SERVICE_TOKEN", "AI_ENGINE") or _k.strip().startswith("GROQ_")) and _v and not os.environ.get(_k.strip()):
            os.environ[_k.strip()] = _v.strip()

# AI_HALF_PRECISION=1 is the low-memory mode used by scripts/start-speech.ps1: speech-to-text with 8-bit weights
# and translation in bfloat16 (about 6 GB in total instead of 10), so the pipeline fits next to Docker on this
# laptop. Off by default: the report's evaluation used float32 for them.
HALF = os.getenv("AI_HALF_PRECISION", "0") == "1"
ENGINE = os.getenv("AI_ENGINE", "real")   # "real" (local models), "groq" (Groq free tier + local Balochi) or "mock" (no models, no internet)
# Groq (AI_ENGINE=groq). Free key: console.groq.com. Models are open-weight; names are checked at start-up.
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_BASE_URL = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1")
GROQ_STT_MODEL = os.getenv("GROQ_STT_MODEL", "whisper-large-v3")
# Free tier (Dec 2026, per model): 100 requests/day, 8,000 tokens/minute. Translation and intent use different models
# so they do not share a quota; intent falls back to GROQ_INTENT_FALLBACK when its own daily quota is used up.
GROQ_LLM_MODEL = os.getenv("GROQ_LLM_MODEL", "openai/gpt-oss-120b")              # intent
GROQ_TRANSLATE_MODEL = os.getenv("GROQ_TRANSLATE_MODEL", "openai/gpt-oss-20b")
GROQ_INTENT_FALLBACK = os.getenv("GROQ_INTENT_FALLBACK", "openai/gpt-oss-20b")
GROQ_MAX_WAIT_SECONDS = float(os.getenv("GROQ_MAX_WAIT_SECONDS", "30"))   # wait this long for a per-minute limit
GROQ_LANGUAGES = {"ur", "pa", "ps", "sd"}   # Whisper has no Balochi: Balochi uses the local models
INTERNAL_TOKEN = os.getenv("AI_SERVICE_TOKEN", "")           # shared secret with the Node API
MAX_AUDIO_BYTES = int(os.getenv("AI_MAX_AUDIO_BYTES", str(2 * 1024 * 1024)))
MAX_AUDIO_SECONDS = float(os.getenv("AI_MAX_AUDIO_SECONDS", "30"))
MIN_AUDIO_SECONDS = 0.4
THREADS = int(os.getenv("AI_THREADS", str(max(1, (os.cpu_count() or 4) - 1))))
SCHEMA_PATH = pathlib.Path(os.getenv("AI_INTENT_SCHEMA", REPO / "shared/intent.schema.json"))

LOCK_PATH = ROOT / "models_lock.json"
MODELS = json.loads(LOCK_PATH.read_text()) if LOCK_PATH.exists() else {}

STT_REPO = "facebook/mms-1b-all"
NLLB_REPO = "facebook/nllb-200-distilled-600M"
BAL_MT_REPO = "shehzadkhalid04/balochi-english-v2"
# Intent model. 1.5B is the evaluated default; AI_INTENT_MODEL=Qwen/Qwen2.5-0.5B-Instruct fits laptops with less free memory.
LLM_REPO = os.getenv("AI_INTENT_MODEL", "Qwen/Qwen2.5-1.5B-Instruct")

# Per-language routing. "mt" picks the translation model; "nllb" is the NLLB source-language code.
LANGUAGES = {
    "ur": {"name": "Urdu", "native": "اردو", "mms": "urd-script_arabic", "mt": "nllb", "nllb": "urd_Arab", "supported": True},
    "pa": {"name": "Punjabi", "native": "پنجابی", "mms": "pan", "mt": "nllb", "nllb": "pan_Guru", "supported": True,
           "note": "MMS transcribes Punjabi in Gurmukhi; the service transliterates it to Shahmukhi for display. "
                   "Typed Shahmukhi text is translated with the Urdu source code (shared vocabulary)."},
    "ps": {"name": "Pashto", "native": "پښتو", "mms": "pus", "mt": "nllb", "nllb": "pbt_Arab", "supported": True},
    "bal": {"name": "Balochi", "native": "بلۏچی", "mms": "bcc-script_arabic", "mt": "marian-bal", "supported": True,
            "note": "Southern Balochi speech model; community Balochi->English model for translation."},
    "sd": {"name": "Sindhi", "native": "سنڌي", "mms": "snd", "mt": "nllb", "nllb": "snd_Arab", "supported": True},
    "skr": {"name": "Saraiki", "native": "سرائیکی", "supported": False,
            "note": "No openly licensed Saraiki speech-recognition or Saraiki->English translation model was found "
                    "(checked MMS-1b-all, Whisper, NLLB-200 and a Hugging Face Hub search)."},
}


def model_path(repo: str) -> str | None:
    return MODELS.get(repo, {}).get("path")


def model_tag(repo: str) -> str:
    m = MODELS.get(repo)
    return f"{repo}@{m['revision'][:10]}" if m else repo
