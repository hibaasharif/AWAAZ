"""Stage 1: speech-to-text with Meta MMS-1b-all (one model, one small adapter per language)."""
import threading

import numpy as np

from . import config
from .translit import gurmukhi_to_shahmukhi


class MmsStt:
    def __init__(self, quantize: bool | None = None):
        import torch
        from transformers import AutoProcessor, Wav2Vec2ForCTC

        torch.set_num_threads(config.THREADS)
        path = config.model_path(config.STT_REPO)
        if not path:
            raise RuntimeError("MMS model not downloaded (run scripts/download_models.py)")
        self.torch = torch
        self.processor = AutoProcessor.from_pretrained(path, target_lang="urd-script_arabic", local_files_only=True)
        self.dtype = torch.float32
        self.model = Wav2Vec2ForCTC.from_pretrained(path, target_lang="urd-script_arabic", ignore_mismatched_sizes=True, local_files_only=True)
        self.model.eval()
        if config.HALF if quantize is None else quantize:
            # Low-memory mode: 8-bit weights for the transformer's Linear layers (~1.3 GB instead of ~4 GB).
            # Not bfloat16: this laptop's CPU has no native bfloat16, which made speech recognition ~20x slower
            # (159 s for a 9 s clip); int8 took 3.6 s. Adapter layers and the output head stay float32.
            names = {n for n, m in self.model.named_modules()
                     if isinstance(m, torch.nn.Linear) and "adapter" not in n and "lm_head" not in n}
            torch.ao.quantization.quantize_dynamic(self.model, names, dtype=torch.qint8, inplace=True)
            self.quantized = True
        else:
            self.quantized = False
        self.current = "urd-script_arabic"
        self.lock = threading.Lock()   # adapter switching mutates the model

    def _load_adapter(self, adapter: str) -> None:
        if not self.quantized:
            self.model.load_adapter(adapter, local_files_only=True)
            return
        # transformers' load_adapter ends with load_state_dict(strict=False), which 8-bit layers reject (they
        # expect their own scale keys). The adapter only holds float32 adapter and output-head weights, so
        # those are assigned by name instead.
        model = self.model

        def assign(state_dict, strict=False):
            params = dict(model.named_parameters())
            for key, value in state_dict.items():
                params[key].data = value.to(params[key].dtype)

        model.load_state_dict = assign
        try:
            model.load_adapter(adapter, local_files_only=True)
        finally:
            del model.load_state_dict

    def transcribe(self, samples: np.ndarray, lang: str) -> dict:
        adapter = config.LANGUAGES[lang]["mms"]
        with self.lock:
            if adapter != self.current:
                self.processor.tokenizer.set_target_lang(adapter)
                self._load_adapter(adapter)
                self.current = adapter
            inputs = self.processor(samples, sampling_rate=16_000, return_tensors="pt")
            with self.torch.inference_mode():
                logits = self.model(**inputs).logits[0].float()
            ids = logits.argmax(dim=-1)
            text = self.processor.decode(ids).strip()
        # Confidence: mean top probability over frames that are not CTC blank.
        probs = logits.softmax(dim=-1).max(dim=-1).values
        blank = self.processor.tokenizer.pad_token_id
        speech = probs[ids != blank]
        confidence = float(speech.mean()) if speech.numel() else 0.0
        display = gurmukhi_to_shahmukhi(text) if lang == "pa" else text
        return {"text": text, "display": display, "confidence": round(confidence, 3), "model": config.model_tag(config.STT_REPO)}
