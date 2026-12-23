"""Groq engine: the same three AI stages, run on Groq's free tier instead of on this computer.

Groq hosts open-weight models (Whisper large-v3 for speech-to-text, open LLMs for translation and intent) behind
an OpenAI-compatible HTTP API. Nothing heavy runs locally, so the laptop needs no extra memory.
Whisper does not know Balochi, so Balochi stays on the local MMS + Marian models, loaded only when a Balochi
command first arrives (see main.load_engines).
The LLM's JSON is still NOT trusted: the Node API validates it strictly (stage 4).
"""
import io
import math
import re
import time
import wave

import httpx
import numpy as np

from . import config
from .audio import SAMPLE_RATE, AudioError
from .intent import build_user_message, first_json_object, load_schema, system_prompt
from .translit import gurmukhi_to_shahmukhi


class AiError(AudioError):
    """An error to show the owner (returned to the Node API as {"error": {code, message}})."""


def wait_seconds(res: httpx.Response) -> float:
    """How long Groq asks us to wait after a 429: retry-after, else the shortest x-ratelimit-reset-* ("29.3s", "3h50m2s")."""
    if res.headers.get("retry-after"):
        try:
            return float(res.headers["retry-after"])
        except ValueError:
            pass
    waits = []
    for key in ("x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"):
        value = res.headers.get(key, "")
        parts = re.findall(r"([\d.]+)(ms|h|m|s)", value)
        if parts:
            unit = {"ms": 0.001, "s": 1, "m": 60, "h": 3600}
            waits.append(sum(float(n) * unit[u] for n, u in parts))
    return min(waits) if waits else float("inf")


TRANSLATE_PROMPT = (
    "You translate what a shop owner in Pakistan said in {name} into plain English.\n"
    "Keep every person's name, phone number, product, number and rupee amount exactly as said. Keep corrections as said "
    "(\"700, no, 900\"). Preserve whether a price is 'each/per kg' vs 'total' (for the whole quantity). "
    "Preserve direction of money clearly: e.g. 'کو 500 بھیج دو' / 'ko 500 bhej do' / 'کو 500 دے دو' = 'Send 500 rupees to <name>', "
    "'نے 500 دیے' / 'سے 500 وصول ہوئے' = '<name> paid 500 rupees', 'رسید بنا دو' = 'make a receipt'. "
    "Translate faithfully: do not answer, explain, add or drop anything.\n"
    "Reply with the English translation only."
)


def to_wav(samples: np.ndarray) -> bytes:
    """16 kHz mono float samples -> 16-bit WAV in memory (no files on disk)."""
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(pcm)
    return buf.getvalue()


def whisper_confidence(segments: list[dict]) -> float:
    """exp(average log-probability), weighted by segment length; lowered when Whisper thinks it heard no speech."""
    if not segments:
        return 0.0
    total = sum(max(s.get("end", 0) - s.get("start", 0), 0.01) for s in segments)
    logp = sum(s.get("avg_logprob", -5) * max(s.get("end", 0) - s.get("start", 0), 0.01) for s in segments) / total
    no_speech = sum(s.get("no_speech_prob", 0) for s in segments) / len(segments)
    return round(max(0.0, min(1.0, math.exp(logp) * (1 - no_speech))), 3)


class GroqEngine:
    def __init__(self, http: httpx.Client | None = None):
        if not config.GROQ_API_KEY and http is None:
            raise RuntimeError("AI_ENGINE=groq needs GROQ_API_KEY in .env (free key from console.groq.com)")
        self.http = http or httpx.Client(
            base_url=config.GROQ_BASE_URL, timeout=60,
            headers={"Authorization": f"Bearer {config.GROQ_API_KEY}"},
        )
        self.schema = load_schema()
        self.intent_prompt = system_prompt(self.schema)
        # Fail at start-up, not on the owner's first command, if a configured model is not offered.
        available = {m["id"] for m in self._call("GET", "/models").get("data", [])}
        wanted = (config.GROQ_STT_MODEL, config.GROQ_LLM_MODEL, config.GROQ_TRANSLATE_MODEL, config.GROQ_INTENT_FALLBACK)
        missing = [m for m in wanted if m and m not in available]
        if missing:
            raise RuntimeError(f"Groq does not offer {missing}. Available: {sorted(available)}")

    def _call(self, method: str, path: str, **kw) -> dict:
        for attempt in range(3):
            try:
                res = self.http.request(method, path, **kw)
            except httpx.HTTPError as e:
                raise AiError("AI_PROVIDER_UNREACHABLE", "The online speech service (Groq) cannot be reached", 503) from e
            if res.status_code != 429:
                break
            wait = wait_seconds(res)
            if attempt == 2 or wait > config.GROQ_MAX_WAIT_SECONDS:
                raise AiError("AI_RATE_LIMITED", "The free limit of the online speech service is used up. Try again later.", 503)
            time.sleep(wait + 0.5)   # a per-minute limit: wait it out instead of failing the owner's command
        if res.status_code in (401, 403):
            raise AiError("AI_PROVIDER_AUTH", "The Groq API key is missing or wrong (GROQ_API_KEY)", 503)
        if res.status_code >= 400:
            raise AiError("AI_PROVIDER_ERROR", f"The online speech service failed ({res.status_code})", 502)
        return res.json()

    def _chat(self, model: str, system: str, user: str, max_tokens: int) -> str:
        body = {
            "model": model, "temperature": 0, "max_completion_tokens": max_tokens,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        if model.startswith("openai/gpt-oss"):
            body["reasoning_effort"] = "low"   # these models think before answering; little thinking is needed here
        data = self._call("POST", "/chat/completions", json=body)
        return (data["choices"][0]["message"].get("content") or "").strip()

    # Stage 1
    def transcribe(self, samples: np.ndarray, lang: str) -> dict:
        data = self._call(
            "POST", "/audio/transcriptions",
            files={"file": ("command.wav", to_wav(samples), "audio/wav")},
            data={"model": config.GROQ_STT_MODEL, "language": lang, "response_format": "verbose_json", "temperature": "0"},
        )
        text = (data.get("text") or "").strip()
        segments = data.get("segments") or []
        conf = whisper_confidence(segments)
        # Only fall back if Whisper returned text without segment metadata at all.
        if text and not segments:
            conf = 0.65
        display = gurmukhi_to_shahmukhi(text) if lang == "pa" else text
        return {"text": text, "display": display, "confidence": conf,
                "model": f"groq:{config.GROQ_STT_MODEL}"}

    # Stage 2
    def translate(self, text: str, lang: str) -> dict:
        from .translate import DIGITS, is_english
        text = text.translate(DIGITS).strip()
        if is_english(text):
            return {"english": text, "model": "passthrough"}
        english = self._chat(config.GROQ_TRANSLATE_MODEL, TRANSLATE_PROMPT.format(name=config.LANGUAGES[lang]["name"]), text, 1000)
        return {"english": english.strip().strip('"'), "model": f"groq:{config.GROQ_TRANSLATE_MODEL}"}

    # Stage 3
    def extract(self, english: str, context: dict | None = None) -> dict:
        model = config.GROQ_LLM_MODEL
        try:
            reply = self._chat(model, self.intent_prompt, build_user_message(english, context), 2000)
        except AiError as e:
            if e.code != "AI_RATE_LIMITED" or not config.GROQ_INTENT_FALLBACK or config.GROQ_INTENT_FALLBACK == model:
                raise
            model = config.GROQ_INTENT_FALLBACK   # the main model's quota is used up: the smaller model has its own
            reply = self._chat(model, self.intent_prompt, build_user_message(english, context), 2000)
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", reply.strip(), flags=re.IGNORECASE)
        try:
            data = first_json_object(cleaned)
        except (ValueError, TypeError):
            data = {"_raw": reply[:2000]}   # returned as-is; the Node API rejects it
        if data.get("actions") == []:
            data = {"actions": [{"type": "unrelated", "params": {}}]}
        return {"intent": data, "model": f"groq:{model}"}
