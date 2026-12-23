"""Downloads the FLEURS dev split (audio + transcripts) for ur, pa, ps, sd into HF_HOME (D:), pinned."""
import json
import os
import pathlib
from huggingface_hub import HfApi, hf_hub_download

assert os.environ.get("HF_HOME", "").lower().startswith("d:"), "HF_HOME must point to D:"
REPO = "google/fleurs"
sha = HfApi().dataset_info(REPO).sha
out = {"repo": REPO, "revision": sha, "license": "cc-by-4.0", "files": {}}
for lang in ["ur_pk", "pa_in", "ps_af", "sd_in"]:
    for f in (f"data/{lang}/dev.tsv", f"data/{lang}/audio/dev.tar.gz"):
        out["files"][f] = hf_hub_download(REPO, f, repo_type="dataset", revision=sha)
        print("ok", f, flush=True)
pathlib.Path(__file__).resolve().parents[1].joinpath("fleurs_lock.json").write_text(json.dumps(out, indent=2))
print("DONE")
