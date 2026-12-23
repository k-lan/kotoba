"""The melody of a recording, relative to the speaker's own voice."""

from dataclasses import dataclass

import numpy as np

RATE = 16000


@dataclass
class Track:
    times: np.ndarray
    semitones: np.ndarray
    middle: float = float("nan")


@dataclass
class Fall:
    accent: int
    confidence: float
    probabilities: list[float]


def track(audio: np.ndarray, rate: int = RATE) -> Track:
    """Pitch in semitones above the speaker's own median, NaN where unvoiced."""
    from swift_f0 import SwiftF0

    found = SwiftF0().detect(audio.astype("float32"), rate, fmin=60, fmax=500)
    voiced = found.confidence > 0.5
    semitones = np.full(len(voiced), np.nan)
    middle = float("nan")
    if voiced.any():
        logs = 12 * np.log2(found.pitch_hz[voiced])
        semitones[voiced] = logs - np.median(logs)
        middle = float(2 ** (np.median(logs) / 12))
    return Track(found.timestamps, semitones, middle)
