"""Stage 2: translation of the owner's words into English.
NLLB-200 (600M distilled) for Urdu, Punjabi, Pashto and Sindhi; a Marian model fine-tuned for Balochi."""
import re
import threading

from . import config

ARABIC = re.compile(r"[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]")
GURMUKHI = re.compile(r"[਀-੿]")
# Eastern Arabic / Urdu digits -> ASCII, so amounts survive translation unchanged.
DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def is_english(text: str) -> bool:
    return not ARABIC.search(text) and not GURMUKHI.search(text)


class Translator:
    def __init__(self):
        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

        torch.set_num_threads(config.THREADS)
        self.torch = torch
        self.lock = threading.Lock()
        nllb = config.model_path(config.NLLB_REPO)
        bal = config.model_path(config.BAL_MT_REPO)
        if not nllb or not bal:
            raise RuntimeError("Translation models not downloaded (run scripts/download_models.py)")
        dtype = torch.bfloat16 if config.HALF else torch.float32
        self._nllb_args = (nllb, dtype)
        self.nllb_tok = self.nllb = None
        if config.ENGINE == "real":
            self._load_nllb()   # real mode loads it at start-up; groq mode only needs the Balochi model
        # The Balochi model is loaded on the first Balochi command, which keeps memory free for the others.
        self._bal_args = (bal, dtype)
        self.bal_tok = self.bal = None

    def _load_nllb(self):
        if self.nllb is None:
            from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
            path, dtype = self._nllb_args
            self.nllb_tok = AutoTokenizer.from_pretrained(path, local_files_only=True)
            # Loaded in float32 and converted afterwards: loading NLLB with dtype=bfloat16 overflows the stack
            # inside transformers' threaded loader on Windows.
            self.nllb = AutoModelForSeq2SeqLM.from_pretrained(path, local_files_only=True).to(dtype).eval()

    def _balochi(self):
        if self.bal is None:
            from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
            path, dtype = self._bal_args
            self.bal_tok = AutoTokenizer.from_pretrained(path, local_files_only=True)
            self.bal = AutoModelForSeq2SeqLM.from_pretrained(path, local_files_only=True).to(dtype).eval()
        return self.bal_tok, self.bal

    def translate(self, text: str, lang: str) -> dict:
        text = text.translate(DIGITS).strip()
        if is_english(text):
            return {"english": text, "model": "passthrough"}
        cfg = config.LANGUAGES[lang]
        with self.lock, self.torch.inference_mode():
            if cfg["mt"] == "marian-bal":
                tok, model_ = self._balochi()
                batch = tok([text], return_tensors="pt", truncation=True, max_length=256)
                out = model_.generate(**batch, num_beams=3, max_new_tokens=160)
                english = tok.batch_decode(out, skip_special_tokens=True)[0]
                model = config.model_tag(config.BAL_MT_REPO)
            else:
                self._load_nllb()
                src = cfg["nllb"]
                if lang == "pa" and ARABIC.search(text):
                    src = "urd_Arab"   # typed Shahmukhi: NLLB has no Shahmukhi code; Urdu shares the script and much vocabulary
                self.nllb_tok.src_lang = src
                batch = self.nllb_tok([text], return_tensors="pt", truncation=True, max_length=256)
                out = self.nllb.generate(**batch, forced_bos_token_id=self.nllb_tok.convert_tokens_to_ids("eng_Latn"), num_beams=3, max_new_tokens=160)
                english = self.nllb_tok.batch_decode(out, skip_special_tokens=True)[0]
                model = f"{config.model_tag(config.NLLB_REPO)} ({src})"
        return {"english": english.strip(), "model": model}
