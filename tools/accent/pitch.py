"""Which mora the pitch falls after, judged from the shape of the melody and not its height."""

from dataclasses import dataclass

import numpy as np
from scipy.optimize import lsq_linear

NOISE = 1.2
EXTRA_FALL = 1.5
RATE = 16000


@dataclass
class Track:
    times: np.ndarray
    semitones: np.ndarray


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
    if voiced.any():
        logs = 12 * np.log2(found.pitch_hz[voiced])
        semitones[voiced] = logs - np.median(logs)
    return Track(found.timestamps, semitones)


def level(pitch: Track, start: float, end: float) -> float:
    """A mora's pitch, taken late because Japanese pitch targets are reached near the mora's end."""
    middle = start + 0.4 * (end - start)
    inside = (pitch.times >= middle) & (pitch.times <= end + 0.01)
    values = pitch.semitones[inside]
    values = values[~np.isnan(values)]
    return float(np.median(values)) if len(values) else float("nan")


def shapes(count: int, accent: int) -> tuple[np.ndarray, np.ndarray]:
    place = np.arange(count)
    rise = (place > 0).astype(float) if accent != 1 else np.zeros(count)
    fall = np.zeros(count)
    if accent:
        fall[accent:] = -1
        fall[accent : accent + 1] = -0.7
    return rise, fall


def locate(levels: list[float]) -> Fall | None:
    """Fit every possible accent of one phrase and weigh them by how well each explains the melody.

    An accent on the last mora looks the same as no accent inside the phrase, so it counts as 0.
    """
    y = np.array(levels)
    known = ~np.isnan(y)
    count = len(y)
    if count < 2 or known.sum() < 2:
        return None
    place = np.arange(count)
    costs = []
    for accent in range(count):
        rise, fall = shapes(count, accent)
        design = np.stack([np.ones(count), rise, fall, place], axis=1)[known]
        low = [-60, 0, EXTRA_FALL if accent else 0, -0.6]
        high = [60, 12, 20, 0.1]
        prior = np.diag([0, 0.1, 0.1, 1.0])
        fit = lsq_linear(np.vstack([design, prior]), np.append(y[known], [0, 0.3, 0.4, -0.2]), (low, high))
        costs.append(np.sum((design @ fit.x - y[known]) ** 2) / (2 * NOISE**2))
    weights = np.exp(min(costs) - np.array(costs))
    weights /= weights.sum()
    best = int(np.argmax(weights))
    return Fall(best, float(weights[best]), weights.tolist())
