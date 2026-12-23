"""Compares Balochi->English options on the 10 Balochi test commands: the community Marian model vs
NLLB-200 with Persian (pes_Arab) or Urdu (urd_Arab) as the source code. Writes language_eval/balochi_mt.json/.md."""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app import config  # noqa: E402
from app.translate import Translator  # noqa: E402

tests = json.loads((ROOT / "eval/testset.json").read_text(encoding="utf-8"))
tr = Translator()
rows = []
for case, text in zip(tests["core_english"], tests["core"]["bal"]):
    row = {"id": case["id"], "balochi": text, "reference": case["en"], "marian": tr.translate(text, "bal")["english"]}
    for src in ("pes_Arab", "urd_Arab"):
        tr.nllb_tok.src_lang = src
        batch = tr.nllb_tok([text], return_tensors="pt")
        with tr.torch.inference_mode():
            out = tr.nllb.generate(**batch, forced_bos_token_id=tr.nllb_tok.convert_tokens_to_ids("eng_Latn"), num_beams=3, max_new_tokens=120)
        row[f"nllb_{src}"] = tr.nllb_tok.batch_decode(out, skip_special_tokens=True)[0]
    rows.append(row)
    print(json.dumps(row, ensure_ascii=False), flush=True)

out = config.REPO / "docs/report/test_evidence/language_eval"
out.mkdir(parents=True, exist_ok=True)
(out / "balochi_mt.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
md = ["# Balochi -> English candidates", "", "| ID | Reference | Marian (balochi-english-v2) | NLLB, Persian source | NLLB, Urdu source |", "|---|---|---|---|---|"]
md += [f"| {r['id']} | {r['reference']} | {r['marian']} | {r['nllb_pes_Arab']} | {r['nllb_urd_Arab']} |" for r in rows]
(out / "balochi_mt.md").write_text("\n".join(md), encoding="utf-8")
