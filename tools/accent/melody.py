"""A learned judge of where the pitch falls. It hears melody and rhythm, never which word was said.

A model that recognises words can answer from the dictionary and miss a learner's mistake, so
the inputs stop at pitch, loudness, length and position. For the same reason its answer is how well
the melody fits each accent, without a preference for the accents that are most common.
"""

from pathlib import Path

import numpy as np

from .align import Span, loudness
from .pitch import Fall, Track
from .text import Sentence

POINTS = (0.15, 0.5, 0.85)


def contour(pitch: Track, spans: list[tuple[float, float]]) -> np.ndarray:
    """Pitch at three points of every mora. NaN where the mora is whispered or silent."""
    rows = []
    for start, end in spans:
        inside = (pitch.times >= start - 0.008) & (pitch.times <= end + 0.008) & ~np.isnan(pitch.semitones)
        times, values = pitch.times[inside], pitch.semitones[inside]
        targets = [start + share * (end - start) for share in POINTS]
        rows.append(np.interp(targets, times, values) if len(times) else [np.nan] * len(POINTS))
    return np.array(rows, dtype=float)


def mora_times(sentence: Sentence, spans: list[Span]) -> list[tuple[float, float]]:
    return [(spans[m.first].start, spans[m.last - 1].end) for m in sentence.morae]


def inputs(audio: np.ndarray, pitch: Track, sentence: Sentence, spans: list[Span]) -> np.ndarray:
    """One row per mora of the whole sentence, so the judge knows the melody around each phrase."""
    times = mora_times(sentence, spans)
    levels = contour(pitch, times)
    flat = levels.reshape(-1)
    known = ~np.isnan(flat)
    filled = np.interp(np.arange(len(flat)), np.flatnonzero(known), flat[known]) if known.any() else np.zeros(len(flat))
    filled = filled.reshape(levels.shape)
    loud = loudness(audio)
    energy = np.array([loud[int(a * 100) : max(int(b * 100), int(a * 100) + 1)].mean() for a, b in times])
    sizes = np.log([max(b - a, 0.02) for a, b in times])
    starts, places = np.zeros(len(times)), np.zeros(len(times))
    for phrase in sentence.phrases:
        starts[phrase.morae[0]] = 1
        places[phrase.morae] = np.arange(len(phrase.morae)) / 10
    gaps = np.array([0.0, *(min(b[0] - a[1], 0.5) * 2 for a, b in zip(times, times[1:], strict=False))])
    steps = np.diff(filled[:, 1], prepend=filled[0, 1])
    columns = [filled / 4, filled[:, 2] / 4 - filled[:, 0] / 4, steps / 4, ~np.isnan(levels[:, 1])]
    columns += [(energy - np.median(energy)) / 10, sizes - np.median(sizes), starts, places, gaps]
    return np.column_stack(columns).astype("float32")


def decide(fits: np.ndarray) -> Fall:
    """Weigh the fits for "never falls", then "falls after mora 1", 2 and so on."""
    weights = np.exp(fits - fits.max())
    weights /= weights.sum()
    best = int(np.argmax(weights))
    return Fall(best, float(weights[best]), weights.tolist())


def doubt(weights: np.ndarray, wanted: int) -> float:
    """How much better the best other accent fits than the wanted one, from 0 to 1."""
    other = np.delete(weights, wanted).max()
    return float(other / (other + weights[wanted] + 1e-12))


def phrase_fits(rows: np.ndarray, morae: list[int]) -> np.ndarray:
    """`rows` holds two numbers per mora: how well a fall after it fits, and a vote for no fall."""
    return np.append(rows[morae, 1].mean(), rows[morae[:-1], 0])


class Judge:
    def __init__(self, path: Path):
        import onnxruntime

        self.session = onnxruntime.InferenceSession(str(path), providers=["CPUExecutionProvider"])

    def __call__(self, audio: np.ndarray, pitch: Track, sentence: Sentence, spans: list[Span]) -> list[Fall | None]:
        rows = self.session.run(None, {"morae": inputs(audio, pitch, sentence, spans)[None]})[0][0]
        levels = contour(pitch, mora_times(sentence, spans))
        found = []
        for phrase in sentence.phrases:
            heard = (~np.isnan(levels[phrase.morae, 1])).sum()
            found.append(decide(phrase_fits(rows, phrase.morae)) if len(phrase.morae) > 1 and heard > 1 else None)
        return found
