"""A learned judge of where the pitch falls. It sees melody only, never which word was said.

A model that recognises words can answer from the dictionary and miss a learner's mistake, so
the inputs stop at pitch, voicing and position.
"""

import json
from pathlib import Path

import numpy as np

from .pitch import Fall, Track

POINTS = (0.15, 0.5, 0.85)
WINDOW = range(-1, 3)


def contour(pitch: Track, spans: list[tuple[float, float]]) -> np.ndarray:
    """Pitch at three points of every mora. NaN where the mora is whispered or silent."""
    rows = []
    for start, end in spans:
        inside = (pitch.times >= start - 0.008) & (pitch.times <= end + 0.008) & ~np.isnan(pitch.semitones)
        times, values = pitch.times[inside], pitch.semitones[inside]
        targets = [start + share * (end - start) for share in POINTS]
        rows.append(np.interp(targets, times, values) if len(times) else [np.nan] * len(POINTS))
    return np.array(rows, dtype=float)


def features(levels: np.ndarray) -> np.ndarray | None:
    """One row for each place the pitch could fall inside the phrase, after mora 1, 2, ..."""
    count = len(levels)
    flat = levels.reshape(-1)
    known = ~np.isnan(flat)
    if count < 2 or known.sum() < 2 * len(POINTS):
        return None
    filled = np.interp(np.arange(len(flat)), np.flatnonzero(known), flat[known]).reshape(count, -1)
    top = filled.max()
    rows = []
    for after in range(1, count):
        base = filled[after - 1, 1]
        near = []
        for offset in WINDOW:
            place = after - 1 + offset
            inside = 0 <= place < count
            near += list(filled[place] - base) if inside else [0.0] * len(POINTS)
            near += [float(inside), float(inside and not np.isnan(levels[place, 1]))]
        before, later = filled[:after], filled[after:]
        rows.append(
            near
            + [before.mean() - later.mean(), before.max() - later.min(), top - base, filled[0, 1] - base]
            + [later[-1, 1] - base, after == 1, after == count - 1, after / count, count / 10]
        )
    return np.array(rows, dtype=float)


def decide(odds: np.ndarray) -> Fall:
    """Turn log-odds for each place into one answer, where 0 means the phrase never falls."""
    scores = np.append(0.0, odds)
    weights = np.exp(scores - scores.max())
    weights /= weights.sum()
    best = int(np.argmax(weights))
    return Fall(best, float(weights[best]), weights.tolist())


class Judge:
    """A small network stored as plain numbers, so it runs without a training library."""

    def __init__(self, path: Path):
        saved = json.loads(path.read_text())
        self.mean, self.scale = np.array(saved["mean"]), np.array(saved["scale"])
        self.layers = [(np.array(w), np.array(b)) for w, b in saved["layers"]]

    def odds(self, rows: np.ndarray) -> np.ndarray:
        x = (rows - self.mean) / self.scale
        for index, (weight, bias) in enumerate(self.layers):
            x = x @ weight + bias
            if index < len(self.layers) - 1:
                x = np.maximum(x, 0)
        return x[:, 0]

    def locate(self, levels: np.ndarray) -> Fall | None:
        rows = features(levels)
        return None if rows is None else decide(self.odds(rows))
