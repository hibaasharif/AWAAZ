"""Evaluation of the AI pipeline. Writes JSON + Markdown to docs/report/test_evidence/language_eval/.

  evaluate.py intent        30 English phrasings: rule-based mock vs LLM (action types + key parameters)
  evaluate.py text          10 core commands per language: translation -> intent (no speech)
  evaluate.py fleurs [N]    speech-to-text on N FLEURS dev utterances per language (WER / CER)
  evaluate.py audio         recordings in eval/recordings/<lang>/c01..c10.(webm|wav|m4a|ogg|mp3): full pipeline
"""
import json
import pathlib
import re
import statistics
import sys
import tarfile
import time
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import config  # noqa: E402

OUT = config.REPO / "docs/report/test_evidence/language_eval"
OUT.mkdir(parents=True, exist_ok=True)
TESTSET = json.loads((ROOT / "eval/testset.json").read_text(encoding="utf-8"))
LANGS = ["ur", "pa", "ps", "sd", "bal"]


def get(actions, path):
    """'1.items.0.qty' -> actions[1].params.items[0].qty (None if absent)."""
    first, *rest = path.split(".")
    i = int(first)
    if i >= len(actions) or not isinstance(actions[i], dict):
        return None
    cur = actions[i].get("params")
    for p in rest:
        if p.isdigit():
            cur = cur[int(p)] if isinstance(cur, list) and int(p) < len(cur) else None
        else:
            cur = cur.get(p) if isinstance(cur, dict) else None
        if cur is None:
            return None
    return cur


def norm_val(v):
    return v.strip().lower() if isinstance(v, str) else v


def score(intent, case):
    actions = (intent or {}).get("actions") or []
    types = [a.get("type") for a in actions if isinstance(a, dict)]
    type_ok = types == case["expect"]
    checks = case.get("check", {})
    bad = [k for k, v in checks.items() if norm_val(get(actions, k)) != norm_val(v)]
    return {"types": types, "typeOk": type_ok, "paramsOk": type_ok and not bad, "wrongParams": bad}


def write(name, data, md):
    (OUT / f"{name}.json").write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    (OUT / f"{name}.md").write_text(md, encoding="utf-8")
    print(md)


def pct(n, d):
    return f"{100 * n / d:.0f}%" if d else "—"


# ----------------------------------------------------------------------------- intent
def eval_intent():
    from app.intent import LlmIntent
    from app.mock import mock_intent
    llm = LlmIntent()
    rows = []
    for case in TESTSET["english"] + TESTSET["core_english"]:
        r = {"id": case["id"], "en": case["en"], "expect": case["expect"]}
        r["mock"] = score(mock_intent(case["en"])["intent"], case)
        t = time.perf_counter()
        out = llm.extract(case["en"])
        r["llmMs"] = int((time.perf_counter() - t) * 1000)
        r["llm"] = score(out["intent"], case)
        r["llmRaw"] = out["intent"]
        rows.append(r)
        print(case["id"], "mock", r["mock"]["paramsOk"], "llm", r["llm"]["paramsOk"], r["llm"]["types"], r["llm"]["wrongParams"], f'{r["llmMs"]}ms', flush=True)
    n = len(rows)
    summary = {
        "cases": n, "model": config.model_tag(config.LLM_REPO),
        "mock": {"types": sum(r["mock"]["typeOk"] for r in rows), "full": sum(r["mock"]["paramsOk"] for r in rows)},
        "llm": {"types": sum(r["llm"]["typeOk"] for r in rows), "full": sum(r["llm"]["paramsOk"] for r in rows),
                "medianMs": int(statistics.median(r["llmMs"] for r in rows))},
    }
    md = [f"# Intent extraction: {n} English commands ({time.strftime('%Y-%m-%d %H:%M')})", "",
          f"LLM: {summary['model']} (PyTorch bfloat16, CPU, greedy decoding). Median latency {summary['llm']['medianMs']} ms.", "",
          "| Engine | Correct action types | Types + key parameters |", "|---|---|---|",
          f"| Rule-based mock | {summary['mock']['types']}/{n} ({pct(summary['mock']['types'], n)}) | {summary['mock']['full']}/{n} ({pct(summary['mock']['full'], n)}) |",
          f"| LLM | {summary['llm']['types']}/{n} ({pct(summary['llm']['types'], n)}) | {summary['llm']['full']}/{n} ({pct(summary['llm']['full'], n)}) |", "",
          "| ID | Command | Expected | LLM output | LLM ok | Mock ok |", "|---|---|---|---|---|---|"]
    for r in rows:
        md.append(f"| {r['id']} | {r['en']} | {', '.join(r['expect'])} | {', '.join(map(str, r['llm']['types']))}{' (wrong: ' + ', '.join(r['llm']['wrongParams']) + ')' if r['llm']['wrongParams'] else ''} | {'yes' if r['llm']['paramsOk'] else 'no'} | {'yes' if r['mock']['paramsOk'] else 'no'} |")
    suffix = "" if config.LLM_REPO.endswith("1.5B-Instruct") else "_" + config.LLM_REPO.split("/")[-1]
    write("intent_english" + suffix, {"summary": summary, "rows": rows}, "\n".join(md))


# ----------------------------------------------------------------------------- text (translation + intent)
def eval_text():
    # Two passes so the translation models and the LLM are never in memory together (laptop RAM).
    import gc
    from app.translate import Translator
    tr = Translator()
    staged = []
    for lang in LANGS:
        for case, text in zip(TESTSET["core_english"], TESTSET["core"][lang]):
            t = time.perf_counter()
            english = tr.translate(text, lang)["english"]
            staged.append((lang, case, text, english, int((time.perf_counter() - t) * 1000)))
            print("mt", lang, case["id"], english, flush=True)
    del tr; gc.collect()
    from app.intent import LlmIntent
    llm = LlmIntent()
    rows = []
    for lang, case, text, english, t_mt in staged:
        t = time.perf_counter()
        intent = llm.extract(english)["intent"]
        t_int = int((time.perf_counter() - t) * 1000)
        s = score(intent, case)
        rows.append({"lang": lang, "id": case["id"], "text": text, "reference": case["en"], "english": english, "mtMs": t_mt, "intentMs": t_int, **s})
        print(lang, case["id"], s["paramsOk"], english, s["types"], flush=True)
    md = [f"# Translation + intent on typed native-language commands ({time.strftime('%Y-%m-%d %H:%M')})", "",
          "Sentences drafted with an AI assistant (see report: pending native-speaker review). No speech recognition in this test.", "",
          "| Language | Correct action types | Types + key parameters | Median translation ms | Median intent ms |", "|---|---|---|---|---|"]
    for lang in LANGS:
        rs = [r for r in rows if r["lang"] == lang]
        md.append(f"| {config.LANGUAGES[lang]['name']} | {sum(r['typeOk'] for r in rs)}/{len(rs)} | {sum(r['paramsOk'] for r in rs)}/{len(rs)} | {int(statistics.median(r['mtMs'] for r in rs))} | {int(statistics.median(r['intentMs'] for r in rs))} |")
    md += ["", "| Lang | ID | Machine translation | Actions | OK |", "|---|---|---|---|---|"]
    md += [f"| {r['lang']} | {r['id']} | {r['english']} | {', '.join(map(str, r['types']))} | {'yes' if r['paramsOk'] else 'no'} |" for r in rows]
    write("text_pipeline", {"rows": rows}, "\n".join(md))


# ----------------------------------------------------------------------------- speech (FLEURS)
FLEURS = {"ur": "ur_pk", "pa": "pa_in", "ps": "ps_af", "sd": "sd_in"}


def _norm_text(s: str) -> str:
    s = unicodedata.normalize("NFKC", s).lower()
    s = "".join(ch for ch in s if not unicodedata.category(ch).startswith("P"))
    return re.sub(r"\s+", " ", s).strip()


def _edits(a, b):
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def wer(ref, hyp):
    r, h = _norm_text(ref).split(), _norm_text(hyp).split()
    return _edits(r, h) / max(1, len(r))


def cer(ref, hyp):
    r, h = _norm_text(ref).replace(" ", ""), _norm_text(hyp).replace(" ", "")
    return _edits(list(r), list(h)) / max(1, len(r))


def eval_fleurs(n=20):
    from app.audio import decode
    from app.stt import MmsStt
    lock = json.loads((ROOT / "fleurs_lock.json").read_text())
    stt = MmsStt()
    rows = []
    for lang, code in FLEURS.items():
        tsv = pathlib.Path(lock["files"][f"data/{code}/dev.tsv"]).read_text(encoding="utf-8").splitlines()
        refs = {}
        for line in tsv:
            cols = line.split("\t")
            refs.setdefault(cols[1], cols[2])       # file name -> raw transcription
        wanted = list(refs)[:n]
        with tarfile.open(lock["files"][f"data/{code}/audio/dev.tar.gz"]) as tar:
            members = {pathlib.Path(m.name).name: m for m in tar.getmembers() if m.isfile()}
            for name in wanted:
                data = tar.extractfile(members[name]).read()
                samples, secs = decode(data)
                t = time.perf_counter()
                out = stt.transcribe(samples, lang)
                ms = int((time.perf_counter() - t) * 1000)
                rows.append({"lang": lang, "file": name, "seconds": round(secs, 2), "ms": ms, "rtf": round(ms / 1000 / secs, 2),
                             "reference": refs[name], "hypothesis": out["text"], "confidence": out["confidence"],
                             "wer": round(wer(refs[name], out["text"]), 3), "cer": round(cer(refs[name], out["text"]), 3)})
                print(lang, name, rows[-1]["wer"], rows[-1]["cer"], out["confidence"], f"{ms}ms", flush=True)
    md = [f"# Speech-to-text on FLEURS dev ({n} utterances per language, {time.strftime('%Y-%m-%d %H:%M')})", "",
          f"Model {config.model_tag(config.STT_REPO)} on CPU. FLEURS (google/fleurs @ {lock['revision'][:10]}, CC-BY-4.0) is read Wikipedia speech, not shop commands.", "",
          "| Language | Utterances | Mean WER | Mean CER | Mean confidence | Real-time factor |", "|---|---|---|---|---|---|"]
    for lang in FLEURS:
        rs = [r for r in rows if r["lang"] == lang]
        md.append(f"| {config.LANGUAGES[lang]['name']} | {len(rs)} | {statistics.mean(r['wer'] for r in rs):.2f} | {statistics.mean(r['cer'] for r in rs):.2f} | {statistics.mean(r['confidence'] for r in rs):.2f} | {statistics.mean(r['rtf'] for r in rs):.2f} |")
    md += ["", "Real-time factor = processing time / audio length (below 1 is faster than real time)."]
    write("stt_fleurs", {"rows": rows}, "\n".join(md))


# ----------------------------------------------------------------------------- owner recordings
def eval_audio():
    from app.audio import decode
    from app.intent import LlmIntent
    from app.stt import MmsStt
    from app.translate import Translator
    rec = ROOT / "eval/recordings"
    stt, tr, llm = MmsStt(), Translator(), LlmIntent()
    cases = {c["id"]: c for c in TESTSET["core_english"]}
    rows = []
    for lang in LANGS:
        for f in sorted((rec / lang).glob("c*.*")) if (rec / lang).exists() else []:
            cid = f.stem.split("_")[0]
            case = cases.get(cid)
            if not case:
                continue
            ref_text = TESTSET["core"][lang][int(cid[1:]) - 1]
            samples, secs = decode(f.read_bytes())
            t0 = time.perf_counter()
            s = stt.transcribe(samples, lang); t1 = time.perf_counter()
            english = tr.translate(s["text"], lang)["english"]; t2 = time.perf_counter()
            intent = llm.extract(english)["intent"]; t3 = time.perf_counter()
            sc = score(intent, case)
            rows.append({"lang": lang, "id": cid, "file": f.name, "seconds": round(secs, 2), "reference": ref_text, "transcript": s["display"],
                         "confidence": s["confidence"], "wer": round(wer(ref_text, s["display"]), 3), "english": english, **sc,
                         "ms": {"stt": int((t1 - t0) * 1000), "translate": int((t2 - t1) * 1000), "intent": int((t3 - t2) * 1000)}})
            print(lang, cid, sc["paramsOk"], s["display"], "|", english, flush=True)
    md = [f"# End-to-end on owner recordings ({time.strftime('%Y-%m-%d %H:%M')})", "",
          "| Language | Recordings | Mean WER | Correct action types | Types + key parameters | Median total ms |", "|---|---|---|---|---|---|"]
    for lang in LANGS:
        rs = [r for r in rows if r["lang"] == lang]
        if rs:
            md.append(f"| {config.LANGUAGES[lang]['name']} | {len(rs)} | {statistics.mean(r['wer'] for r in rs):.2f} | {sum(r['typeOk'] for r in rs)}/{len(rs)} | {sum(r['paramsOk'] for r in rs)}/{len(rs)} | {int(statistics.median(sum(r['ms'].values()) for r in rs))} |")
        else:
            md.append(f"| {config.LANGUAGES[lang]['name']} | 0 | — | — | — | — |")
    write("audio_e2e", {"rows": rows}, "\n".join(md))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "intent"
    {"intent": eval_intent, "text": eval_text, "fleurs": lambda: eval_fleurs(int(sys.argv[2]) if len(sys.argv) > 2 else 20), "audio": eval_audio}[cmd]()
