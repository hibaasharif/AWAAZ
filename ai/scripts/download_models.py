"""Downloads the exact model files the AI service uses into HF_HOME (D:\\Awaaz\\.cache\\huggingface).
Pinned to commit hashes, which are printed and saved to models_lock.json for the report."""
import json
import os
import pathlib
from huggingface_hub import HfApi, snapshot_download

assert os.environ.get("HF_HOME", "").lower().startswith("d:"), "HF_HOME must point to D:"
api = HfApi()
MODELS = [
    # repo, files to fetch
    ("facebook/mms-1b-all", ["config.json", "preprocessor_config.json", "tokenizer_config.json", "special_tokens_map.json", "vocab.json", "model.safetensors",
                             "adapter.urd-script_arabic.safetensors", "adapter.pan.safetensors", "adapter.pus.safetensors",
                             "adapter.bcc-script_arabic.safetensors", "adapter.snd.safetensors"]),
    ("facebook/nllb-200-distilled-600M", ["config.json", "generation_config.json", "pytorch_model.bin", "sentencepiece.bpe.model", "special_tokens_map.json", "tokenizer.json", "tokenizer_config.json"]),
    ("shehzadkhalid04/balochi-english-v2", ["config.json", "generation_config.json", "model.safetensors", "source.spm", "target.spm", "tokenizer_config.json", "vocab.json"]),
    # Intent LLM, run with PyTorch. (The GGUF build for llama.cpp was tried first; the prebuilt
    # llama-cpp-python wheel needs AVX-512, which this laptop's i7-1255U does not have.)
    # Smaller intent model for laptops with less free memory (AI_INTENT_MODEL), see README "Real speech".
    ("Qwen/Qwen2.5-0.5B-Instruct", ["config.json", "generation_config.json", "model.safetensors", "tokenizer.json", "tokenizer_config.json", "vocab.json", "merges.txt", "LICENSE"]),
    ("Qwen/Qwen2.5-1.5B-Instruct", ["config.json", "generation_config.json", "model.safetensors", "tokenizer.json", "tokenizer_config.json", "vocab.json", "merges.txt", "LICENSE"]),
]
lock = {}
for repo, files in MODELS:
    info = api.model_info(repo)
    present = {s.rfilename for s in info.siblings}
    wanted = [f for f in files if f in present]
    missing = sorted(set(files) - present)
    path = snapshot_download(repo, revision=info.sha, allow_patterns=wanted)
    lic = next((t.split(":", 1)[1] for t in info.tags if t.startswith("license:")), "unknown")
    lock[repo] = {"revision": info.sha, "license": lic, "files": wanted, "path": path}
    print(f"{repo} @ {info.sha[:10]} licence={lic} files={len(wanted)} missing={missing}", flush=True)
pathlib.Path(__file__).resolve().parents[1].joinpath("models_lock.json").write_text(json.dumps(lock, indent=2))
print("DONE")
