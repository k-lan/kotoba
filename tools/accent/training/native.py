"""Learn how native speech sounds overall, from conversations between a learner and a native.

python -m tools.accent.training.native recordings.jsonl native_clips.jsonl model_folder output_folder

Both voices share each recording, so the model cannot tell them apart by microphone or room.
Each line of recordings.jsonl holds "id", "audio", "level" (0 lowest), "language", and "shares":
[{"start", "end", "native", "learner"}] with the characters each person said in that stretch.
"""

import json
import pickle
import sys
from pathlib import Path

import numpy as np

from .. import pitch
from ..align import loudness
from ..check import load

RATE = 16000
WINDOW, HOP = 1.5, 0.75
CLIP = (3.0, 8.0)
PER_SPEAKER = 60
SPEAKER_MODEL = "microsoft/wavlm-base-plus-sv"
SAME_VOICE = 0.9


def device() -> str:
    import torch

    return "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"


class Voices:
    def __init__(self):
        from transformers import AutoFeatureExtractor, WavLMForXVector

        self.prepare = AutoFeatureExtractor.from_pretrained(SPEAKER_MODEL)
        self.model = WavLMForXVector.from_pretrained(SPEAKER_MODEL).to(device()).eval()

    def __call__(self, pieces: list[np.ndarray]) -> np.ndarray:
        import torch

        found = []
        for at in range(0, len(pieces), 32):
            batch = self.prepare(pieces[at : at + 32], sampling_rate=RATE, return_tensors="pt", padding=True)
            with torch.inference_mode():
                found.append(self.model(**batch.to(device())).embeddings.cpu().numpy())
        x = np.concatenate(found)
        return x / np.linalg.norm(x, axis=1, keepdims=True)


class Sounds:
    """Average hidden states of a Japanese speech model, one vector for each layer."""

    def __init__(self, folder: str):
        from transformers import AutoFeatureExtractor, HubertModel

        self.prepare = AutoFeatureExtractor.from_pretrained(folder)
        self.model = HubertModel.from_pretrained(folder).to(device()).eval()

    def __call__(self, audio: np.ndarray) -> np.ndarray:
        import torch

        batch = self.prepare(audio, sampling_rate=RATE, return_tensors="pt").to(device())
        with torch.inference_mode():
            layers = self.model(**batch, output_hidden_states=True).hidden_states
        return np.stack([layer[0].mean(0).float().cpu().numpy() for layer in layers])


def split(audio: np.ndarray, shares: list[dict], voices: Voices) -> dict | None:
    """Separate the two voices, then use how much each person said over time to tell who is who."""
    from sklearn.cluster import KMeans

    level = loudness(audio)
    floor = np.percentile(level, 95) - 30
    starts = [s for s in np.arange(0, len(audio) / RATE - WINDOW, HOP) if np.mean(level[int(s * 100) : int((s + WINDOW) * 100)] > floor) > 0.6]
    x = voices([audio[int(s * RATE) : int((s + WINDOW) * RATE)] for s in starts])
    means = KMeans(2, n_init=10, random_state=0).fit(x).cluster_centers_
    means /= np.linalg.norm(means, axis=1, keepdims=True)
    margin = x @ means[1] - x @ means[0]
    starts = np.array(starts)
    one, native = [], []
    for share in shares:
        inside = margin[(starts >= share["start"]) & (starts < share["end"])]
        said = share["native"] + share["learner"]
        if len(inside) >= 10 and said:
            one.append(np.mean(inside > 0))
            native.append(share["native"] / said)
    if len(one) < 4:
        return None
    match = float(np.corrcoef(one, native)[0, 1])
    gap = abs(np.mean(one) - np.mean(native)) - abs(1 - np.mean(one) - np.mean(native))
    agree = abs(gap) < 0.2 or (match > 0) == (gap < 0)
    if not np.isfinite(match) or abs(match) < 0.3 or not agree:
        return None
    side = margin if match > 0 else -margin
    sure = np.quantile(np.abs(margin), 0.2)
    clips: dict[str, list[tuple[float, float]]] = {"native": [], "learner": []}
    run: list[float] = []
    for at, value in zip([*starts, np.inf], [*side, 0.0], strict=True):
        joined = run and at - run[-1] <= WINDOW + 0.01 and np.sign(value) == run_side and abs(value) > sure
        if run and (not joined or run[-1] + WINDOW - run[0] >= CLIP[1]):
            if run[-1] + WINDOW - run[0] >= CLIP[0]:
                clips["native" if run_side > 0 else "learner"].append((run[0], run[-1] + WINDOW))
            run = []
        if np.isfinite(at) and abs(value) > sure:
            if not run:
                run_side = np.sign(value)
            run.append(at)
    return {"clips": clips, "match": match, "apart": float(means[0] @ means[1])}


def prosody(audio: np.ndarray) -> np.ndarray:
    """Melody and rhythm without words: range, movement, voicing and how evenly beats fall."""
    track = pitch.track(audio)
    known = track.semitones[~np.isnan(track.semitones)]
    if len(known) < 30:
        return np.full(14, np.nan)
    steps = np.diff(track.semitones)
    steps = steps[~np.isnan(steps)]
    steps = steps[np.abs(steps) < 4]
    level = loudness(audio)
    smooth = np.convolve(level, np.ones(5) / 5, "same")
    peaks = [i for i in range(4, len(smooth) - 4) if smooth[i] == smooth[i - 4 : i + 5].max() and smooth[i] > level.max() - 25]
    gaps = np.diff(peaks) / 100
    gaps = gaps[(gaps > 0.05) & (gaps < 0.6)]
    if len(gaps) < 5:
        return np.full(14, np.nan)
    uneven = np.mean(np.abs(np.diff(gaps)) / (gaps[1:] + gaps[:-1]))
    heights = smooth[peaks]
    return np.array(
        [*np.percentile(known, [5, 25, 75, 95]), known.std(), np.mean(np.abs(steps)), steps.std(), np.mean(steps < -0.4), np.mean(steps > 0.4)]
        + [np.mean(~np.isnan(track.semitones)), gaps.mean(), gaps.std(), uneven, heights.std()]
    )


def describe(audio: np.ndarray, sounds: Sounds) -> dict:
    audio = audio / (np.sqrt(np.mean(audio**2)) + 1e-6) * 0.05
    return {"sounds": sounds(audio), "prosody": prosody(audio)}


def gather(recordings: list[dict], natives: list[dict], folder: str) -> dict:
    voices, sounds = Voices(), Sounds(folder)
    rng = np.random.default_rng(0)
    clips, skipped = [], []
    for item in recordings:
        audio = load(item["audio"])
        parts = split(audio, item["shares"], voices)
        if not parts or min(len(c) for c in parts["clips"].values()) < 5:
            skipped.append(item["id"])
            continue
        print(item["id"], f"match {parts['match']:.2f}", {k: len(v) for k, v in parts["clips"].items()}, flush=True)
        for role, spans in parts["clips"].items():
            chosen = [spans[i] for i in sorted(rng.permutation(len(spans))[:PER_SPEAKER])]
            pieces = [audio[int(a * RATE) : int(b * RATE)] for a, b in chosen]
            voice = voices(pieces).mean(0)
            for span, piece in zip(chosen, pieces, strict=True):
                clips.append(describe(piece, sounds) | {"recording": item["id"], "role": role, "span": span, "voice": voice})
    outside = []
    for item in natives:
        audio = load(item["audio"])[: int(CLIP[1] * RATE)]
        if len(audio) >= CLIP[0] * RATE:
            outside.append(describe(audio, sounds))
    return {"clips": clips, "outside": outside, "skipped": skipped}


def linked(clips: list[dict]) -> dict[str, int]:
    """Put recordings that share an interviewer in one group, so no voice is in training and testing."""
    voices = {}
    for clip in clips:
        if clip["role"] == "native":
            voices[clip["recording"]] = clip["voice"] / np.linalg.norm(clip["voice"])
    names = list(voices)
    group = {n: i for i, n in enumerate(names)}
    for i, a in enumerate(names):
        for b in names[:i]:
            if voices[a] @ voices[b] > SAME_VOICE:
                old, new = group[a], group[b]
                group = {k: new if v == old else v for k, v in group.items()}
    return group


def model():
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    return make_pipeline(SimpleImputer(), StandardScaler(), LogisticRegression(C=0.003, class_weight="balanced", max_iter=2000))


def main() -> None:
    from scipy.stats import spearmanr
    from sklearn.metrics import roc_auc_score
    from sklearn.model_selection import GroupKFold

    recordings, natives = ([json.loads(x) for x in Path(p).read_text().splitlines() if x] for p in sys.argv[1:3])
    out = Path(sys.argv[4])
    out.mkdir(parents=True, exist_ok=True)
    cache = out / "native.pkl"
    if not cache.exists():
        cache.write_bytes(pickle.dumps(gather(recordings, natives, sys.argv[3])))
    data = pickle.loads(cache.read_bytes())
    clips = data["clips"]
    facts = {r["id"]: r for r in recordings}
    group = linked(clips)
    groups = np.array([group[c["recording"]] for c in clips])
    y = np.array([c["role"] == "native" for c in clips])
    names = np.array([f"{c['recording']} {c['role']}" for c in clips])
    folds = min(5, len(set(groups)))
    print(len(clips), "clips,", len(group), "recordings,", len(set(groups)), "groups after linking interviewers, skipped", data["skipped"])
    if folds < 2:
        sys.exit("Every recording was linked to one interviewer. Raise SAME_VOICE after checking the voices.")
    depth = len(clips[0]["sounds"])
    kinds = {"prosody": lambda c: c["prosody"]} | {f"layer {i}": lambda c, i=i: c["sounds"][i] for i in range(depth)}
    summary = {"skipped": data["skipped"], "groups": len(set(groups)), "results": {}}
    for kind, take in kinds.items():
        x = np.stack([take(c) for c in clips])
        score = np.zeros(len(clips))
        for train, test in GroupKFold(folds).split(x, y, groups):
            score[test] = model().fit(x[train], y[train]).decision_function(x[test])
        person = {n: float(score[names == n].mean()) for n in sorted(set(names))}
        pairs = [person[f"{r} native"] > person[f"{r} learner"] for r in group]
        levels = [(facts[r]["level"], person[f"{r} learner"]) for r in group if facts[r]["level"] is not None]
        rho = spearmanr(*zip(*levels, strict=True)) if len(levels) > 4 else None
        outside = model().fit(x, y).decision_function(np.stack([take(c) for c in data["outside"]])) if data["outside"] else []
        summary["results"][kind] = {
            "clip AUC": round(float(roc_auc_score(y, score)), 3),
            "native above learner in the same recording": f"{sum(pairs)} of {len(pairs)}",
            "learner score against level": [round(float(rho.statistic), 2), round(float(rho.pvalue), 3)] if rho else None,
            "read native clips scored native": round(float(np.mean(np.array(outside) > 0)), 3) if len(outside) else None,
            "people": {n: round(v, 2) for n, v in person.items()},
        }
        print(kind, {k: v for k, v in summary["results"][kind].items() if k != "people"}, flush=True)
    (out / "native-report.json").write_text(json.dumps(summary, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
