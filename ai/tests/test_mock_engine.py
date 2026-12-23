"""Mock-engine tests: run with no models (AI_ENGINE=mock)."""
import io
import math
import os
import struct
import wave

os.environ["AI_ENGINE"] = "mock"
os.environ["AI_SERVICE_TOKEN"] = "test-token"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import config  # noqa: E402

config.INTERNAL_TOKEN = "test-token"
from app.audio import AudioError, decode  # noqa: E402
from app.main import app  # noqa: E402
from app.mock import mock_intent, words_to_numbers  # noqa: E402
from app.translit import gurmukhi_to_shahmukhi  # noqa: E402

H = {"x-internal-token": "test-token"}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def actions(english):
    return mock_intent(english)["intent"]["actions"]


def test_requires_internal_token(client):
    assert client.post("/v1/interpret", data={"language": "ur", "english": "hi"}).status_code == 401
    assert client.post("/v1/interpret", data={"language": "ur", "english": "hi"}, headers={"x-internal-token": "nope"}).status_code == 401


def test_sale_and_payment_in_one_sentence():
    a = actions("Ahmed bought a sewing machine for 12,000 rupees and he paid 2000 rupees.")
    assert a == [
        {"type": "invoice.create", "params": {"customerName": "Ahmed", "items": [{"productName": "sewing machine", "qty": 1, "unitPrice": 12000}]}},
        {"type": "payment.record", "params": {"customerName": "Ahmed", "amount": 2000, "method": None}},
    ]


@pytest.mark.parametrize("english,type_", [
    ("Who hasn't paid this month?", "report.pending_dues"),
    ("Show me pending dues", "report.pending_dues"),
    ("Who is my best customer this month?", "report.best_customer"),
    ("What are today's sales?", "report.daily_sales"),
    ("How much did I sell today", "report.daily_sales"),
    ("Give me the stock report", "report.inventory"),
    ("How was the business today, give me a summary", "report.daily_summary"),
    ("Remind Sana", "reminder.send"),
    ("Add customer Bilal 0300 1234567", "customer.create"),
    ("Add 50 packets of tea at 400 each", "stock.add"),
    ("5 packets of biscuits got damaged", "stock.reduce"),
    ("Set the stock of sugar to 20", "stock.adjust"),
    ("Give Ahmed Rs 500 off", "invoice.discount"),
    ("Send 500 to Ali", "payment.send"),
    ("Transfer 1500 to Zara on 03001234567 via EasyPaisa", "payment.send"),
    ("Hamza ko 500 bhej do", "payment.send"),
    ("Give Bilal 500 rupees", "payment.send"),
    ("Paid the electricity bill 3500", "expense.record"),
    ("What is the weather tomorrow?", "unrelated"),
    ("Please file my income tax", "unsupported"),
])
def test_phrasings(english, type_):
    assert actions(english)[0]["type"] == type_


def test_correction_uses_the_last_value():
    a = actions("Sana paid 1200, no sorry 1500")
    assert a[0]["params"]["amount"] == 1500


def test_missing_price_is_left_null_not_guessed():
    a = actions("Sana bought a dupatta")
    assert a[0]["params"]["items"][0]["unitPrice"] is None


def test_clarification_answer_fills_the_missing_slot():
    ctx = {"actions": actions("Sana bought a dupatta"), "missing": ["items[0].unitPrice"], "question": "price?"}
    out = mock_intent("1500 rupees", ctx)["intent"]["actions"]
    assert out[0]["params"]["items"][0]["unitPrice"] == 1500


def test_number_words():
    assert words_to_numbers("twelve thousand and 2k and 1 lakh") == "12000 and 2000 and 100000"


def test_native_text_through_the_api(client):
    r = client.post("/v1/interpret", headers=H, data={"language": "ur", "text": "اس مہینے کس نے پیسے نہیں دیے؟"})
    assert r.status_code == 200
    body = r.json()
    assert body["english"] == "Who hasn't paid this month?"
    assert body["intent"]["actions"][0]["type"] == "report.pending_dues"
    assert body["models"]["translate"] == "mock-phrasebook"


@pytest.mark.parametrize("lang", ["ur", "pa", "ps", "sd", "bal"])
def test_each_supported_language_has_a_working_mock_sentence(client, lang):
    import json
    phrases = json.loads((config.ROOT / "app/mock_phrases.json").read_text(encoding="utf-8"))[lang]
    text, english = next(iter(phrases.items()))  # first sentence: sale + payment
    r = client.post("/v1/interpret", headers=H, data={"language": lang, "text": text}).json()
    assert r["english"] == english
    assert [a["type"] for a in r["intent"]["actions"]] == ["invoice.create", "payment.record"]


def test_saraiki_is_reported_unsupported(client):
    r = client.post("/v1/interpret", headers=H, data={"language": "skr", "text": "x"})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "LANGUAGE_UNSUPPORTED"


def test_input_required_and_audio_rejected_in_mock(client):
    assert client.post("/v1/interpret", headers=H, data={"language": "ur"}).status_code == 422
    r = client.post("/v1/interpret", headers=H, data={"language": "ur"}, files={"audio": ("a.wav", wav(1.0), "audio/wav")})
    assert r.json()["detail"]["code"] == "AUDIO_NOT_AVAILABLE_IN_MOCK"


def wav(seconds: float, freq: float = 440.0, amp: float = 0.5) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
        n = int(seconds * 16000)
        w.writeframes(b"".join(struct.pack("<h", int(amp * 32767 * math.sin(2 * math.pi * freq * i / 16000))) for i in range(n)))
    return buf.getvalue()


def test_audio_limits():
    samples, secs = decode(wav(1.5))
    assert abs(secs - 1.5) < 0.05 and samples.dtype.name == "float32"
    for data, code in [(wav(config.MAX_AUDIO_SECONDS + 2), "AUDIO_TOO_LONG"), (wav(0.1), "AUDIO_TOO_SHORT"),
                       (wav(1.0, amp=0.0), "AUDIO_SILENT"), (b"not audio at all" * 100, "AUDIO_INVALID")]:
        with pytest.raises(AudioError) as e:
            decode(data)
        assert e.value.code == code


def test_audio_size_limit():
    with pytest.raises(AudioError) as e:
        decode(b"\0" * (config.MAX_AUDIO_BYTES + 1))
    assert e.value.code == "AUDIO_TOO_LARGE"


def test_gurmukhi_to_shahmukhi():
    assert gurmukhi_to_shahmukhi("ਪੰਜਾਬ") == "پنجاب"
    assert gurmukhi_to_shahmukhi("ਸ਼ਹਿਰ") == "شہر"
