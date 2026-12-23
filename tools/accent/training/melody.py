"""Train the pitch judge and measure usual lengths on native readings.

python -m tools.accent.training.melody clips.jsonl output_folder

Each line of clips.jsonl holds "audio" (a path) and "text", and "speaker" when it is known. The
label is the dictionary's accent, which natives do not always follow, so no score can reach 100%.
"""

import json
import pickle
import re
import sys
import warnings
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from .. import melody, pitch, timing
from ..align import align
from ..check import HERE, SURE, UNLIKELY, load
from ..text import expected

LONGEST_PHONE = 0.45
FOLDS = 5


def read(clip: dict) -> dict | None:
    warnings.filterwarnings("ignore")
    if re.search(r"[A-Za-zＡ-Ｚａ-ｚ]", clip["text"]):
        return None
    try:
        audio = load(clip["audio"])
        sentence = expected(clip["text"])
        spans = align(audio, sentence)
    except (ValueError, RuntimeError, IndexError):
        return None
    track = pitch.track(audio)
    phrases = []
    for phrase in sentence.phrases:
        morae = [sentence.morae[i] for i in phrase.morae]
        inside = spans[morae[0].first : morae[-1].last]
        if max(s.end - s.start for s in inside) > LONGEST_PHONE:
            continue
        levels = melody.contour(track, [(spans[m.first].start, spans[m.last - 1].end) for m in morae])
        rows = melody.features(levels)
        if rows is not None:
            phrases.append({"accent": phrase.accent, "count": len(morae), "rows": rows})
    wide = {k: (0.0, np.inf) for k in timing.NORMS}
    lengths = [(i.kind, i.ratio) for i in timing.lengths(sentence, spans, wide)]
    return {"text": clip["text"], "speaker": clip.get("speaker"), "phrases": phrases, "lengths": lengths}


def fit(phrases: list[dict], seed: int = 0):
    from sklearn.neural_network import MLPClassifier
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    x = np.vstack([p["rows"] for p in phrases])
    y = np.concatenate([np.arange(1, len(p["rows"]) + 1) == p["accent"] for p in phrases])
    net = MLPClassifier((64, 32), alpha=0.01, batch_size=512, early_stopping=True, max_iter=60, random_state=seed)
    return make_pipeline(StandardScaler(), net).fit(x, y)


def save(model, note: str, path: Path) -> None:
    scaler, net = model[0], model[1]
    layers = [[w.round(5).tolist(), b.round(5).tolist()] for w, b in zip(net.coefs_, net.intercepts_, strict=True)]
    path.write_text(json.dumps({"note": note, "mean": scaler.mean_.round(5).tolist(), "scale": scaler.scale_.round(5).tolist(), "layers": layers}))


def verdict(heard: pitch.Fall, wanted: int, sure: float = SURE, unlikely: float = UNLIKELY) -> str:
    if heard.accent == wanted:
        return "match"
    return "differs" if heard.confidence >= sure and heard.probabilities[wanted] <= unlikely else "unclear"


def report(name: str, phrases: list[dict], heard: list[pitch.Fall], sure: float = SURE, unlikely: float = UNLIKELY) -> dict:
    """A phrase really said with accent b, checked against another accent a, is a real-voice mistake."""
    rng = np.random.default_rng(0)
    tables = {k: Counter() for k in ("said as the dictionary says", "any wrong accent", "false fall on a flat phrase", "missing fall")}
    for phrase, fall in zip(phrases, heard, strict=True):
        said, count = phrase["accent"], phrase["count"]
        tables["said as the dictionary says"][verdict(fall, said, sure, unlikely)] += 1
        wrong = int(rng.choice([a for a in range(count) if a != said]))
        tables["any wrong accent"][verdict(fall, wrong, sure, unlikely)] += 1
        if said:
            tables["false fall on a flat phrase"][verdict(fall, 0, sure, unlikely)] += 1
        else:
            tables["missing fall"][verdict(fall, int(rng.integers(1, count)), sure, unlikely)] += 1
    result = {k: {v: round(n / t.total(), 3) for v, n in sorted(t.items())} | {"phrases": t.total()} for k, t in tables.items() if t}
    result["same as dictionary"] = round(float(np.mean([f.accent == p["accent"] for p, f in zip(phrases, heard, strict=True)])), 3)
    print(name, json.dumps(result, indent=1), sep="\n")
    return result


def main() -> None:
    from sklearn.model_selection import GroupKFold

    clips = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines() if line]
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    cache = out / "melody.pkl"
    if cache.exists():
        read_clips = pickle.loads(cache.read_bytes())
    else:
        with ProcessPoolExecutor() as pool:
            read_clips = [c for c in pool.map(read, clips, chunksize=8) if c]
        cache.write_bytes(pickle.dumps(read_clips))
    phrases = [p | {"text": c["text"], "speaker": c["speaker"]} for c in read_clips for p in c["phrases"]]
    print(f"{len(read_clips)} of {len(clips)} clips usable, {len(phrases)} phrases")

    by_speaker = all(p["speaker"] for p in phrases)
    groups = [p["speaker"] if by_speaker else p["text"] for p in phrases]
    heard: list = [None] * len(phrases)
    for train, test in GroupKFold(FOLDS).split(phrases, groups=groups):
        used = [phrases[i] for i in train]
        if by_speaker:
            texts = {phrases[i]["text"] for i in test}
            used = [p for p in used if p["text"] not in texts] or used
        save(fit(used), "fold", out / "fold.json")
        judge = melody.Judge(out / "fold.json")
        for i in test:
            heard[i] = melody.decide(judge.odds(phrases[i]["rows"]))
    old = melody.Judge(HERE / "melody.json")
    summary = {
        "held out by": "speaker" if by_speaker else "sentence only: the same voice may be in training and testing",
        "new": report("New judge, on phrases it was not trained on", phrases, heard),
        "previous": report("Previous judge", phrases, [melody.decide(old.odds(p["rows"])) for p in phrases]),
    }
    print("False flags and catches at other thresholds")
    summary["thresholds"] = []
    for sure in (0.5, 0.6, 0.7, 0.8, 0.9):
        for unlikely in (0.05, 0.1, 0.2):
            rng = np.random.default_rng(1)
            right = np.mean([verdict(h, p["accent"], sure, unlikely) == "differs" for p, h in zip(phrases, heard, strict=True)])
            wrong = [int(rng.choice([a for a in range(p["count"]) if a != p["accent"]])) for p in phrases]
            caught = np.mean([verdict(h, w, sure, unlikely) == "differs" for h, w in zip(heard, wrong, strict=True)])
            summary["thresholds"].append([sure, unlikely, round(float(right), 3), round(float(caught), 3)])
            print(sure, unlikely, f"false flags {right:.3f}", f"caught {caught:.3f}")

    ratios: dict[str, list[float]] = {}
    for clip in read_clips:
        for kind, ratio in clip["lengths"]:
            ratios.setdefault(kind, []).append(ratio)
    norms = {k: [round(float(q), 2) for q in np.percentile(v, [1.5, 98.5])] for k, v in ratios.items()}
    norms["short"][0] = 0.0
    summary["lengths"] = {k: {"count": len(v), "median": round(float(np.median(v)), 2), "usual": norms[k]} for k, v in ratios.items()}
    print(json.dumps(summary["lengths"], indent=1))
    (out / "norms.json").write_text(json.dumps(norms))
    save(fit(phrases), f"Trained on {len(phrases)} phrases from {len(read_clips)} native clips.", out / "melody.json")
    (out / "melody-report.json").write_text(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
