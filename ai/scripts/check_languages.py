"""Checks which of the six target languages each candidate model actually supports, using
only small metadata files from the Hugging Face Hub (no model weights are downloaded).
Output: docs/report/references/language_support.json (+ printed table)."""
import json
import pathlib
from huggingface_hub import list_repo_files, hf_hub_download

TARGETS = {
    "ur": "Urdu", "pa": "Punjabi (Shahmukhi)", "ps": "Pashto",
    "bal": "Balochi", "sd": "Sindhi", "skr": "Saraiki",
}
# ISO 639-3 codes (and macro/variant codes) that could stand for each language.
CODES = {
    "ur": ["urd"], "pa": ["pnb", "pan"], "ps": ["pbt", "pus", "pst", "pbu"],
    "bal": ["bal", "bcc", "bgp", "bgn"], "sd": ["snd"], "skr": ["skr"],
}
out = {}

# 1) MMS-1b-all ASR: one adapter file per language, e.g. adapter.urd-script_arabic.safetensors
files = list_repo_files("facebook/mms-1b-all")
adapters = sorted({f.split("adapter.")[1].split(".safetensors")[0] for f in files if f.startswith("adapter.") and f.endswith(".safetensors")})
out["mms-1b-all (ASR)"] = {k: [a for a in adapters if a.split("-")[0] in CODES[k]] for k in TARGETS}
out["_mms_adapter_count"] = len(adapters)

# 2) Whisper: language tokens in the generation config
gc = json.load(open(hf_hub_download("openai/whisper-small", "generation_config.json")))
wl = gc["lang_to_id"]
whisper_codes = {"ur": "<|ur|>", "pa": "<|pa|>", "ps": "<|ps|>", "bal": None, "sd": "<|sd|>", "skr": None}
out["whisper (ASR)"] = {k: ([v] if v and v in wl else []) for k, v in whisper_codes.items()}

# 3) NLLB-200: language codes in the tokenizer's special tokens
st = json.load(open(hf_hub_download("facebook/nllb-200-distilled-600M", "special_tokens_map.json")))
nllb = st["additional_special_tokens"]
out["nllb-200 (MT)"] = {k: [c for c in nllb if c.split("_")[0] in CODES[k]] for k in TARGETS}

# 4) MADLAD-400 MT: target-language tags <2xx> in the SentencePiece vocab are not in a small file,
#    so we check the language list in the model card instead.
try:
    card = open(hf_hub_download("google/madlad400-3b-mt", "README.md"), encoding="utf-8").read()
    out["madlad400 (MT)"] = {k: [c for c in CODES[k] if f"| {c} " in card or f"`{c}`" in card or f" {c}," in card] for k in TARGETS}
except Exception as e:  # noqa: BLE001
    out["madlad400 (MT)"] = {"error": str(e)}

dest = pathlib.Path(__file__).resolve().parents[2] / "docs/report/references/language_support.json"
dest.write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
for model, langs in out.items():
    if model.startswith("_"):
        print(model, langs); continue
    print(f"\n{model}")
    for k, v in (langs.items() if isinstance(langs, dict) else []):
        print(f"  {TARGETS.get(k, k):22} {v}")
