"""Writes models_lock.docker.json: models_lock.json with paths rewritten for the container, where the
D: Hugging Face cache is mounted read-only at /models."""
import json
import pathlib

root = pathlib.Path(__file__).resolve().parents[1]
lock = json.loads((root / "models_lock.json").read_text())
for v in lock.values():
    rel = pathlib.PureWindowsPath(v["path"]).as_posix().split("/hub/", 1)[1]
    v["path"] = f"/models/hub/{rel}"
(root / "models_lock.docker.json").write_text(json.dumps(lock, indent=2))
print({k: v["path"] for k, v in lock.items()})
