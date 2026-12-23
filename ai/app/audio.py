"""Audio decoding in memory (no temporary files): any browser format -> 16 kHz mono float32."""
import io

import av
import numpy as np

from . import config

SAMPLE_RATE = 16_000


class AudioError(Exception):
    def __init__(self, code: str, message: str, status: int = 422):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def decode(data: bytes) -> tuple[np.ndarray, float]:
    """Returns (samples, seconds). Rejects files that are too long, too short or not audio."""
    if len(data) > config.MAX_AUDIO_BYTES:
        raise AudioError("AUDIO_TOO_LARGE", "Recording is too large", 413)
    try:
        with av.open(io.BytesIO(data), mode="r") as container:
            if not container.streams.audio:
                raise AudioError("AUDIO_INVALID", "No audio in the upload")
            resampler = av.AudioResampler(format="flt", layout="mono", rate=SAMPLE_RATE)
            chunks, total = [], 0
            limit = int(config.MAX_AUDIO_SECONDS * SAMPLE_RATE)
            for frame in container.decode(audio=0):
                for out in resampler.resample(frame):
                    arr = out.to_ndarray().reshape(-1)
                    chunks.append(arr)
                    total += arr.size
                    if total > limit:   # stop decoding early: do not trust the declared duration
                        raise AudioError("AUDIO_TOO_LONG", f"Recording is longer than {config.MAX_AUDIO_SECONDS:.0f} seconds")
            for out in resampler.resample(None):
                chunks.append(out.to_ndarray().reshape(-1))
    except AudioError:
        raise
    except Exception as e:  # noqa: BLE001 - any decoder error means the upload is not usable audio
        raise AudioError("AUDIO_INVALID", "Could not read the recording") from e
    samples = np.concatenate(chunks).astype(np.float32) if chunks else np.zeros(0, np.float32)
    seconds = samples.size / SAMPLE_RATE
    if seconds < config.MIN_AUDIO_SECONDS:
        raise AudioError("AUDIO_TOO_SHORT", "Recording is too short")
    peak = float(np.abs(samples).max()) if samples.size else 0.0
    if peak < 1e-3:
        raise AudioError("AUDIO_SILENT", "The recording is silent")
    return samples / max(peak, 1e-6) * 0.9, seconds   # normalise loudness
