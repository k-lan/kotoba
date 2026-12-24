"""Find when each phone of a known sentence was said."""

from dataclasses import dataclass

import numpy as np

from .text import Sentence

RATE = 16000
FRAME = 160
SHORTEST_PAUSE = 0.2
SYMBOLS = {"sil": "pau", "kw": "k", "gw": "g"}


@dataclass
class Span:
    phone: str
    start: float
    end: float


class SilentRecording(ValueError):
    pass


_aligner = None


def _spans(audio: np.ndarray, phones: list[str]) -> list[Span]:
    global _aligner
    if _aligner is None:
        import pydomino

        _aligner = pydomino.Aligner()
    symbols = " ".join(SYMBOLS.get(p, p) for p in phones)
    return [Span(p, float(a), float(b)) for (a, b, _), p in zip(_aligner.align(audio, symbols, 2), phones, strict=True)]


def loudness(audio: np.ndarray) -> np.ndarray:
    frames = audio[: len(audio) // FRAME * FRAME].reshape(-1, FRAME)
    return 10 * np.log10(np.mean(frames**2, axis=1) + 1e-10)


def silences(audio: np.ndarray) -> list[tuple[float, float]]:
    """Quiet stretches inside the speech, long enough to be a pause and not a っ."""
    level = loudness(audio)
    quiet = level < max(np.percentile(level, 95) - 35, np.percentile(level, 5) + 6)
    found, start = [], None
    for index, value in enumerate([*quiet, False]):
        if value and start is None:
            start = index
        elif not value and start is not None:
            if start and index < len(quiet) and (index - start) / 100 >= SHORTEST_PAUSE:
                found.append((start / 100, index / 100))
            start = None
    return found


def align(audio: np.ndarray, sentence: Sentence) -> list[Span]:
    """Spans in the order of `sentence.phones`.

    Learners pause where the text has no comma. A silence away from an expected pause goes to the
    nearest phrase boundary, so it is not counted as a very long consonant.
    """
    if len(audio) < RATE // 4 or np.percentile(loudness(audio), 95) < -60:
        raise SilentRecording("No speech in the recording")
    if len(audio) / RATE < 0.05 * len(sentence.phones):
        raise SilentRecording("The recording is too short for the sentence")
    audio = np.clip(audio, -1, 1).astype("float32")
    spans = _spans(audio, sentence.phones)
    starts = [sentence.morae[p.morae[0]].first for p in sentence.phrases[1:]]
    boundaries = [i for i in starts if sentence.phones[i - 1] not in ("pau", "sil")]
    chosen = set()
    for start, end in silences(audio):
        middle = (start + end) / 2
        inside = next((i for i, s in enumerate(spans) if s.start <= middle < s.end), None)
        if inside is None or spans[inside].phone in ("pau", "sil") or not boundaries:
            continue
        near = min(boundaries, key=lambda i: abs(spans[i].start - middle))
        if abs(spans[near].start - middle) < 0.5:
            chosen.add(near)
    if not chosen:
        return spans
    phones, kept = [], []
    for index, phone in enumerate(sentence.phones):
        if index in chosen:
            phones.append("pau")
        kept.append(len(phones))
        phones.append(phone)
    spans = _spans(audio, phones)
    return [spans[i] for i in kept]
