"""Score how close speech is to native speech, learning from native recordings only.

python -m tools.accent.training.likeness natives.jsonl recordings.jsonl separated.pkl model_folder output_folder

The model never hears a learner or an interviewer while it is built, so it cannot memorise either.
The test is whether, inside one conversation on one microphone, the native scores above the
learner. High and low voices are each compared with natives of the same kind, and pairs of the same
kind are reported alone, because otherwise a woman interviewing a man could pass for a native and a
learner. `separated.pkl` is the output of tools.accent.training.native, which found who spoke when.
"""

import json
import pickle
import sys
import warnings
from pathlib import Path

import numpy as np

from .. import pitch
from ..check import load
from ..likeness import FEWEST, HIGH_VOICE, LAYERS, Sounds
from .native import RATE, prosody

PARTS = 48


class Native:
    """Where each phone usually sits in the model's space when a native says it."""

    def __init__(self, clips: list[dict], layer: int):
        from sklearn.decomposition import PCA

        x = np.concatenate([c["states"][layer] for c in clips]).astype("float32")
        phones = np.concatenate([c["phones"] for c in clips])
        self.layer = layer
        self.parts = PCA(PARTS, whiten=True, random_state=0).fit(x)
        z = self.parts.transform(x)
        self.means = {p: z[phones == p].mean(0) for p in np.unique(phones) if (phones == p).sum() >= 100}
        rest = np.concatenate([z[phones == p] - m for p, m in self.means.items()])
        self.inverse = np.linalg.inv(np.cov(rest.T) + 0.05 * np.eye(PARTS))

    def __call__(self, clip: dict) -> float:
        z = self.parts.transform(clip["states"][self.layer].astype("float32"))
        far = [(v - self.means[p]) @ self.inverse @ (v - self.means[p]) for v, p in zip(z, clip["phones"], strict=True) if p in self.means]
        return -float(np.mean(far)) if len(far) >= FEWEST - 2 else float("nan")


class Melody:
    def __init__(self, clips: list[dict]):
        x = np.stack([c["prosody"] for c in clips if not np.isnan(c["prosody"]).any()])
        self.mean, self.scale = x.mean(0), x.std(0)
        self.inverse = np.linalg.inv(np.cov(((x - self.mean) / self.scale).T) + 0.1 * np.eye(x.shape[1]))

    def __call__(self, clip: dict) -> float:
        z = (clip["prosody"] - self.mean) / self.scale
        return -float(z @ self.inverse @ z)


def hear(audio: np.ndarray, sounds: Sounds) -> dict | None:
    found = sounds(audio)
    return found and found | {"prosody": prosody(audio), "voice": pitch.track(audio).middle}


def gather(natives: list[dict], recordings: dict[str, dict], separated: list[dict], folder: str) -> tuple[list, list]:
    sounds = Sounds(folder)
    normal = []
    for index, one in enumerate(natives):
        audio = load(one["audio"])
        short = index % 5 == 0
        start = len(audio) // 3 if short else 0
        found = hear(audio[start : start + (2 + index // 5 % 3 if short else 8) * RATE], sounds)
        if found:
            normal.append(found | {"short": short})
    print(len(normal), "native clips", flush=True)
    people, at, audio = [], None, None
    for clip in separated:
        if clip["recording"] != at:
            at = clip["recording"]
            audio = load(recordings[at]["audio"])
            print(at, flush=True)
        start, end = clip["span"]
        found = hear(audio[int(start * RATE) : int(end * RATE)], sounds)
        if found:
            people.append(found | {"recording": at, "role": clip["role"]})
    return normal, people


def save(native: Native, scorers: dict, held: list[dict], path: Path) -> None:
    """Keep what "SOUNDS TOGETHER" needs, so the practice page can score a recording."""
    usual = []
    for high in (False, True):
        for name in ("sounds, layer 9", "low entropy", "certainty"):
            scores = [scorers[name](c) for c in held if (c["voice"] > HIGH_VOICE) == high]
            usual.append((np.nanmean(scores), np.nanstd(scores)))
    np.savez(
        path,
        middle=native.parts.mean_,
        parts=native.parts.components_ / np.sqrt(native.parts.explained_variance_)[:, None],
        inverse=native.inverse,
        phones=np.array(list(native.means)),
        means=np.stack(list(native.means.values())),
        usual=np.array(usual).reshape(2, 3, 2),
    )


def interval(pairs: np.ndarray) -> list[float]:
    rng = np.random.default_rng(0)
    return [round(float(q), 2) for q in np.quantile([rng.choice(pairs, len(pairs)).mean() for _ in range(2000)], [0.025, 0.975])]


def main() -> None:
    from scipy.stats import spearmanr, wilcoxon

    warnings.filterwarnings("ignore")
    natives = [json.loads(x) for x in Path(sys.argv[1]).read_text().splitlines() if x]
    recordings = {r["id"]: r for r in (json.loads(x) for x in Path(sys.argv[2]).read_text().splitlines() if x)}
    out = Path(sys.argv[5])
    out.mkdir(parents=True, exist_ok=True)
    cache = out / "likeness.pkl"
    if not cache.exists():
        separated = [c for c in pickle.loads(Path(sys.argv[3]).read_bytes())["clips"] if c["recording"] in recordings]
        cache.write_bytes(pickle.dumps(gather(natives, recordings, separated, sys.argv[4])))
    normal, people = pickle.loads(cache.read_bytes())
    built, held = [c for c in normal if not c["short"]], [c for c in normal if c["short"]]
    scorers = {f"sounds, layer {i}": Native(built, i) for i in LAYERS} | {"melody and rhythm": Melody(built)}
    scorers |= {"certainty": lambda c: c["certainty"], "low entropy": lambda c: -c["entropy"], "speed": lambda c: c["rate"]}
    print(len(built), "clips to learn from,", len(held), "of 2 to 4 seconds, like a practice sentence, to set the zero point")
    voices: dict[tuple[str, str], list[float]] = {}
    for clip in people:
        voices.setdefault((clip["recording"], clip["role"]), []).append(clip["voice"])
    kind = {who: bool(np.nanmedian(v) > HIGH_VOICE) for who, v in voices.items()}
    kinds = {}
    for name, scorer in scorers.items():
        usual = {}
        for high in (True, False):
            scores = [scorer(c) for c in held if (c["voice"] > HIGH_VOICE) == high]
            usual[high] = (np.nanmean(scores), np.nanstd(scores))
        middles = [usual[kind[c["recording"], c["role"]]] for c in people]
        kinds[name] = [(scorer(c) - middle) / spread for c, (middle, spread) in zip(people, middles, strict=True)]
    kinds["SOUNDS TOGETHER"] = list(np.nanmean([kinds["sounds, layer 9"], kinds["low entropy"], kinds["certainty"]], axis=0))
    kinds["sounds and melody together"] = list(np.nanmean([kinds["sounds, layer 9"], kinds["low entropy"], kinds["melody and rhythm"]], axis=0))
    save(scorers["sounds, layer 9"], scorers, held, out / "likeness.npz")
    summary = {}
    rates: dict[tuple[str, str], list[float]] = {}
    for clip in people:
        rates.setdefault((clip["recording"], clip["role"]), []).append(clip["rate"])
    speed = {who: float(np.mean(v)) for who, v in rates.items()}
    ids = sorted({c["recording"] for c in people})
    for name, scores in kinds.items():
        person = {
            (i, role): float(np.nanmean([s for s, c in zip(scores, people, strict=True) if c["recording"] == i and c["role"] == role]))
            for i in ids
            for role in ("native", "learner")
            if any(c["recording"] == i and c["role"] == role for c in people)
        }
        both = [i for i in ids if (i, "native") in person and (i, "learner") in person]
        gaps = np.array([person[i, "native"] - person[i, "learner"] for i in both])
        english = np.array([recordings[i]["language"] == "英語" for i in both])
        levels = np.array([np.nan if recordings[i]["level"] is None else recordings[i]["level"] for i in both], dtype=float)
        known = ~np.isnan(levels)
        alike = np.array([kind[i, "native"] == kind[i, "learner"] for i in both])
        pace = np.array([speed[i, "native"] - speed[i, "learner"] for i in both])
        design = np.stack([np.ones(len(pace)), pace], axis=1)
        same_pace = np.linalg.lstsq(design, gaps, rcond=None)[0][0] / gaps.std()
        rho = spearmanr(levels[known], -gaps[known])
        summary[name] = {
            "native above learner": f"{int((gaps > 0).sum())} of {len(gaps)}",
            "share and 95% range": [round(float((gaps > 0).mean()), 2), *interval(gaps > 0)],
            "same voice type only": [f"{int((gaps[alike] > 0).sum())} of {int(alike.sum())}", *(interval(gaps[alike] > 0) if alike.any() else [])],
            "gap left at equal speed, in standard deviations": round(float(same_pace), 2),
            "p": round(float(wilcoxon(gaps).pvalue), 4),
            "English speakers": f"{int((gaps[english] > 0).sum())} of {int(english.sum())}",
            "closer to the native at higher levels": [round(float(rho.statistic), 2), round(float(rho.pvalue), 3)],
            "people": {i: [round(person[i, "native"], 2), round(person[i, "learner"], 2)] for i in both},
        }
        print(name, json.dumps({k: v for k, v in summary[name].items() if k != "people"}), flush=True)
    (out / "likeness-report.json").write_text(json.dumps(summary, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
