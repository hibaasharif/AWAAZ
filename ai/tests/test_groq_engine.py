"""Groq engine tests against a fake Groq server (httpx.MockTransport): no key, no internet needed."""
import io
import json
import wave

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import config, groq_engine, main
from app.groq_engine import AiError, GroqEngine, to_wav, whisper_confidence

H = {"x-internal-token": "test-token"}


class FakeGroq:
    """Records requests and answers like Groq's OpenAI-compatible API."""

    def __init__(self, models=("whisper-large-v3", "openai/gpt-oss-120b", "openai/gpt-oss-20b"), chat=None, status=200):
        self.models, self.chat, self.status, self.calls = models, chat or (lambda body: "{}"), status, []

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.calls.append(req)
        if self.status != 200:
            return httpx.Response(self.status, json={"error": {"message": "nope"}})
        if req.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": m} for m in self.models]})
        if req.url.path.endswith("/audio/transcriptions"):
            return httpx.Response(200, json={"text": " احمد نے دو کلو چینی لی ", "segments": [
                {"start": 0, "end": 2, "avg_logprob": -0.1, "no_speech_prob": 0.01}]})
        body = json.loads(req.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": self.chat(body)}}]})

    def engine(self):
        return GroqEngine(http=httpx.Client(base_url="https://groq.test/openai/v1", transport=httpx.MockTransport(self)))


def tone(seconds=1.0):
    t = np.arange(int(16000 * seconds)) / 16000
    return (0.5 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)


def test_missing_model_fails_at_startup():
    with pytest.raises(RuntimeError, match="does not offer"):
        FakeGroq(models=("whisper-large-v3", "openai/gpt-oss-120b")).engine()


def test_wav_encoding_is_16k_mono_pcm():
    with wave.open(io.BytesIO(to_wav(tone(0.5)))) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth(), w.getnframes()) == (16000, 1, 2, 8000)


def test_confidence_from_whisper_segments():
    assert whisper_confidence([]) == 0.0
    assert whisper_confidence([{"start": 0, "end": 1, "avg_logprob": -0.05, "no_speech_prob": 0}]) > 0.9
    assert whisper_confidence([{"start": 0, "end": 1, "avg_logprob": -2.5, "no_speech_prob": 0.5}]) < 0.1


def test_transcribe_sends_language_and_audio():
    fake = FakeGroq()
    r = fake.engine().transcribe(tone(), "ur")
    req = fake.calls[-1]
    assert req.url.path.endswith("/audio/transcriptions")
    assert b'name="language"\r\n\r\nur' in req.content and b"RIFF" in req.content
    assert r["text"] == "احمد نے دو کلو چینی لی" and r["confidence"] > 0.8 and r["model"] == "groq:whisper-large-v3"


def test_translate_uses_llm_and_keeps_english_as_is():
    seen = {}

    def chat(body):
        seen.update(body)
        return '"Ahmed took 2 kg of sugar."'
    fake = FakeGroq(chat=chat)
    g = fake.engine()
    assert g.translate("احمد نے ۲ کلو چینی لی", "ur")["english"] == "Ahmed took 2 kg of sugar."
    assert "Urdu" in seen["messages"][0]["content"] and "2" in seen["messages"][1]["content"]   # Urdu digits made ASCII
    assert seen["temperature"] == 0 and seen["reasoning_effort"] == "low" and seen["model"] == "openai/gpt-oss-20b"
    calls = len(fake.calls)
    assert g.translate("Ahmed paid 500", "ur") == {"english": "Ahmed paid 500", "model": "passthrough"}
    assert len(fake.calls) == calls   # no request for English text


def test_extract_parses_json_and_never_returns_empty():
    g = FakeGroq(chat=lambda b: 'Sure: {"actions": [{"type": "payment.record", "params": {"customerName": "Ahmed", "amount": 500, "method": null}}]}').engine()
    assert g.extract("Ahmed paid 500")["intent"]["actions"][0]["type"] == "payment.record"
    assert FakeGroq(chat=lambda b: '{"actions": []}').engine().extract("hello")["intent"] == {"actions": [{"type": "unrelated", "params": {}}]}
    assert "_raw" in FakeGroq(chat=lambda b: "I cannot").engine().extract("x")["intent"]   # the Node API rejects it


def test_context_is_sent_for_follow_up_answers():
    seen = {}
    g = FakeGroq(chat=lambda b: seen.update(b) or '{"actions": []}').engine()
    g.extract("900", {"actions": [{"type": "invoice.create"}], "question": "What is the price?"})
    assert "The owner now answers: 900" in seen["messages"][1]["content"]


def test_wait_seconds_reads_groq_headers():
    from app.groq_engine import wait_seconds
    assert wait_seconds(httpx.Response(429, headers={"retry-after": "7"})) == 7
    assert wait_seconds(httpx.Response(429, headers={"x-ratelimit-reset-tokens": "29.3s", "x-ratelimit-reset-requests": "3h50m24s"})) == pytest.approx(29.3)
    assert wait_seconds(httpx.Response(429, headers={"x-ratelimit-reset-tokens": "577ms"})) == pytest.approx(0.577)
    assert wait_seconds(httpx.Response(429)) == float("inf")


def test_short_per_minute_limit_is_waited_out(monkeypatch):
    monkeypatch.setattr(groq_engine.time, "sleep", lambda s: None)
    fake, hits = FakeGroq(chat=lambda b: "Ahmed paid 500."), {"n": 0}

    def flaky(req):
        if req.url.path.endswith("/chat/completions") and hits["n"] == 0:
            hits["n"] += 1
            return httpx.Response(429, headers={"retry-after": "2"})
        return fake(req)
    g = fake.engine()
    g.http = httpx.Client(base_url="https://groq.test/openai/v1", transport=httpx.MockTransport(flaky))
    assert g.translate("احمد نے پانچ سو دیے", "ur")["english"] == "Ahmed paid 500."


def test_intent_falls_back_when_daily_quota_is_used_up():
    def handler(req):
        if req.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": m} for m in ("whisper-large-v3", "openai/gpt-oss-120b", "openai/gpt-oss-20b")]})
        body = json.loads(req.content)
        if body["model"] == "openai/gpt-oss-120b":
            return httpx.Response(429, headers={"x-ratelimit-reset-requests": "3h10m"})   # daily quota: no waiting
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"actions": [{"type": "report.daily_sales", "params": {}}]}'}}]})
    g = GroqEngine(http=httpx.Client(base_url="https://groq.test/openai/v1", transport=httpx.MockTransport(handler)))
    r = g.extract("How much did I sell today?")
    assert r["model"] == "groq:openai/gpt-oss-20b" and r["intent"]["actions"][0]["type"] == "report.daily_sales"


@pytest.mark.parametrize("status,code", [(429, "AI_RATE_LIMITED"), (401, "AI_PROVIDER_AUTH"), (500, "AI_PROVIDER_ERROR")])
def test_provider_errors_become_clear_messages(status, code):
    g = FakeGroq().engine()
    g.http = httpx.Client(base_url="https://groq.test/openai/v1", transport=httpx.MockTransport(FakeGroq(status=status)))
    with pytest.raises(AiError) as e:
        g.translate("سلام", "ur")
    assert e.value.code == code


def test_endpoint_routes_balochi_to_local_models(monkeypatch):
    fake = FakeGroq(chat=lambda b: "Bilal paid 300." if "translation only" in b["messages"][0]["content"]
                    else '{"actions": [{"type": "payment.record", "params": {"customerName": "Bilal", "amount": 300, "method": null}}]}')
    monkeypatch.setattr(groq_engine, "GroqEngine", lambda: fake.engine())

    class LocalStt:
        def __init__(self, quantize=None):
            assert quantize is True

        def transcribe(self, samples, lang):
            return {"text": "بلال سئے سد دات", "display": "بلال سئے سد دات", "confidence": 0.9, "model": "local-mms"}

    class LocalMt:
        def translate(self, text, lang):
            return {"english": "Bilal gave 300.", "model": "local-marian"}
    import app.stt
    import app.translate
    monkeypatch.setattr(app.stt, "MmsStt", LocalStt)
    monkeypatch.setattr(app.translate, "Translator", LocalMt)
    monkeypatch.setattr(config, "INTERNAL_TOKEN", "test-token")
    main.engines.clear()
    main.load_groq_engines()
    client = TestClient(main.app)   # no "with": the lifespan (real model loading) is not run
    wav = to_wav(tone())
    ur = client.post("/v1/interpret", data={"language": "ur"}, files={"audio": ("a.wav", wav, "audio/wav")}, headers=H).json()
    assert ur["models"] == {"stt": "groq:whisper-large-v3", "translate": "groq:openai/gpt-oss-20b", "intent": "groq:openai/gpt-oss-120b"}
    assert ur["intent"]["actions"][0]["params"]["amount"] == 300
    bal = client.post("/v1/interpret", data={"language": "bal"}, files={"audio": ("a.wav", wav, "audio/wav")}, headers=H).json()
    assert bal["models"]["stt"] == "local-mms" and bal["models"]["translate"] == "local-marian"
    assert bal["english"] == "Bilal gave 300." and bal["models"]["intent"] == "groq:openai/gpt-oss-120b"
    main.engines.clear()
