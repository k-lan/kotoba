"""Train the pitch judge and measure usual lengths on native readings.

python -m tools.accent.training.melody train.jsonl test.jsonl output_folder

Each line holds "audio" (a path) and "text", and may hold "labels" (a full-context label file whose
accents were marked by a person). Without labels the target is the dictionary's accent, which
natives do not always follow. Every test voice must be absent from train.jsonl.
"""

import json
import pickle
import re
import sys
import warnings
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path

import numpy as np

from .. import melody, pitch, timing
from ..align import align
from ..check import load
from ..text import expected, parse

LONGEST_PHONE = 0.45
WIDTH = 96
EPOCHS = 30
FALSE_FLAGS = 0.05
SMOOTH = 0.05


def read(clip: dict) -> dict | None:
    warnings.filterwarnings("ignore")
    try:
        if clip.get("labels"):
            sentence = parse(Path(clip["labels"]).read_text().splitlines())
        elif re.search(r"[A-Za-zＡ-Ｚａ-ｚ]", clip["text"]):
            return None
        else:
            sentence = expected(clip["text"])
        audio = load(clip["audio"])
        spans = align(audio, sentence)
    except (ValueError, RuntimeError, IndexError, AttributeError, KeyError):
        return None
    track = pitch.track(audio)
    levels = melody.contour(track, melody.mora_times(sentence, spans))
    phrases = []
    for phrase in sentence.phrases:
        first, last = sentence.morae[phrase.morae[0]].first, sentence.morae[phrase.morae[-1]].last
        longest = max(s.end - s.start for s in spans[first:last])
        if len(phrase.morae) > 1 and longest <= LONGEST_PHONE and (~np.isnan(levels[phrase.morae, 1])).sum() > 1:
            phrases.append((phrase.morae, phrase.accent))
    wide = {k: (0.0, np.inf) for k in timing.NORMS}
    lengths = [(i.kind, i.ratio) for i in timing.lengths(sentence, spans, wide)]
    return {"text": clip["text"], "rows": melody.inputs(audio, track, sentence, spans), "phrases": phrases, "lengths": lengths}


def gather(listing: str, cache: Path) -> list[dict]:
    clips = [json.loads(line) for line in Path(listing).read_text().splitlines() if line]
    if not cache.exists():
        with ProcessPoolExecutor(mp_context=get_context("spawn")) as pool:
            cache.write_bytes(pickle.dumps([c for c in pool.map(read, clips, chunksize=8) if c and c["phrases"]]))
    found = pickle.loads(cache.read_bytes())
    print(f"{listing}: {len(found)} of {len(clips)} clips usable, {sum(len(c['phrases']) for c in found)} phrases", flush=True)
    return found


def network(width: int):
    import torch
    from torch import nn

    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            self.enter = nn.Conv1d(width, WIDTH, 1)
            self.blocks = nn.ModuleList(nn.Conv1d(WIDTH, WIDTH, 3, padding=d, dilation=d) for d in (1, 2, 4, 1, 2))
            self.drop = nn.Dropout(0.15)
            self.leave = nn.Conv1d(WIDTH, 2, 1)

        def forward(self, morae):
            x = self.enter(morae.transpose(1, 2))
            for block in self.blocks:
                x = x + self.drop(torch.relu(block(x)))
            return self.leave(x).transpose(1, 2)

    return Net()


def common(clips: list[dict]) -> dict[int, np.ndarray]:
    """How common each accent is among phrases of each length."""
    counts: dict[int, np.ndarray] = {}
    for clip in clips:
        for morae, accent in clip["phrases"]:
            counts.setdefault(len(morae), np.full(len(morae), 1.0))[accent] += 1
    return {n: np.log(c / c.sum()) for n, c in counts.items()}


def train(clips: list[dict], seed: int = 0):
    """Adding how common each accent is during training leaves the network to learn only the fit."""
    import torch

    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    usual = common(clips)
    net = network(clips[0]["rows"].shape[1])
    steps = EPOCHS * (len(clips) // 16 + 1)
    optimiser = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=0.01)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimiser, 2e-3, total_steps=steps)
    net.train()
    for _ in range(EPOCHS):
        order = rng.permutation(len(clips))
        for at in range(0, len(order), 16):
            batch = [clips[i] for i in order[at : at + 16]]
            longest = max(len(c["rows"]) for c in batch)
            rows = torch.zeros(len(batch), longest, batch[0]["rows"].shape[1])
            for i, clip in enumerate(batch):
                rows[i, : len(clip["rows"])] = torch.from_numpy(clip["rows"])
            out = net(rows)
            phrases = [(i, morae, accent) for i, clip in enumerate(batch) for morae, accent in clip["phrases"]]
            size = max(len(morae) for _, morae, _ in phrases)
            clip_of = torch.tensor([i for i, _, _ in phrases])[:, None]
            place = torch.tensor([morae + [morae[-1]] * (size - len(morae)) for _, morae, _ in phrases])
            count = torch.tensor([len(morae) for _, morae, _ in phrases])[:, None]
            inside = torch.arange(size)[None] < count
            prior = np.full((len(phrases), size), -1e4)
            for row, (_, morae, _) in zip(prior, phrases, strict=True):
                row[: len(morae)] = usual[len(morae)]
            falls = out[clip_of, place, 0][:, :-1]
            flat = (out[clip_of, place, 1] * inside).sum(1, keepdim=True) / count
            fits = torch.cat([flat, falls], 1) + torch.tensor(prior, dtype=torch.float32)
            likely = torch.log_softmax(fits, 1)
            said = likely.gather(1, torch.tensor([accent for _, _, accent in phrases])[:, None]).mean()
            spread = ((likely * inside).sum(1, keepdim=True) / count).mean()
            loss = -(1 - SMOOTH) * said - SMOOTH * spread
            optimiser.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
            optimiser.step()
            schedule.step()
    return net.eval()


def hear(net, clips: list[dict]) -> list[tuple[int, int, np.ndarray]]:
    import torch

    found = []
    for clip in clips:
        with torch.inference_mode():
            rows = net(torch.from_numpy(clip["rows"])[None])[0].numpy()
        for morae, accent in clip["phrases"]:
            found.append((len(morae), accent, np.array(melody.decide(melody.phrase_fits(rows, morae)).probabilities)))
    return found


def report(name: str, heard: list, limit: float) -> dict:
    """A phrase truly said with accent b, checked against accent a, is a real-voice mistake."""
    rng = np.random.default_rng(0)
    flagged: dict[str, list[bool]] = {}
    right = []
    for count, said, weights in heard:
        flagged.setdefault("correct phrase flagged", []).append(melody.doubt(weights, said) > limit)
        right.append(int(weights.argmax()) == said)
        wrong = int(rng.choice([a for a in range(count) if a != said]))
        flagged.setdefault("any wrong accent caught", []).append(melody.doubt(weights, wrong) > limit)
        if said:
            flagged.setdefault("added fall on a flat phrase caught", []).append(melody.doubt(weights, 0) > limit)
        else:
            flagged.setdefault("missing fall caught", []).append(melody.doubt(weights, int(rng.integers(1, count))) > limit)
    result = {k: round(float(np.mean(v)), 3) for k, v in flagged.items()} | {"right accent chosen": round(float(np.mean(right)), 3), "phrases": len(right)}
    print(name, json.dumps(result, indent=1), flush=True)
    return result


def main() -> None:
    import torch
    from sklearn.model_selection import GroupKFold

    warnings.filterwarnings("ignore")
    out = Path(sys.argv[3])
    out.mkdir(parents=True, exist_ok=True)
    clips, fresh = gather(sys.argv[1], out / "train.pkl"), gather(sys.argv[2], out / "test.pkl")
    texts = {c["text"] for c in fresh}
    clips = [c for c in clips if c["text"] not in texts]
    held = []
    for a, b in GroupKFold(4).split(clips, groups=[c["text"] for c in clips]):
        held += hear(train([clips[i] for i in a]), [clips[i] for i in b])
    limit = float(np.quantile([melody.doubt(w, said) for _, said, w in held], 1 - FALSE_FLAGS))
    net = train(clips)
    test = hear(net, fresh)
    summary = {
        "limit": limit,
        "training voices, new sentences": report("Training voices, new sentences", held, limit),
        "new voices, new sentences": report("New voices, new sentences", test, limit),
        "test limits": {},
    }
    for share in (0.02, 0.05, 0.1):
        at = float(np.quantile([melody.doubt(w, said) for _, said, w in test], 1 - share))
        summary["test limits"][str(share)] = report(f"New voices when {share:.0%} of correct phrases are flagged", test, at) | {"limit": at}
    summary["most common confusions"] = [
        {"morae": n, "said": a, "heard": b, "count": c}
        for (n, a, b), c in Counter((n, a, int(w.argmax())) for n, a, w in test if w.argmax() != a).most_common(15)
    ]
    ratios: dict[str, list[float]] = {}
    for clip in clips:
        for kind, ratio in clip["lengths"]:
            ratios.setdefault(kind, []).append(ratio)
    norms = {k: [round(float(q), 2) for q in np.percentile(v, [1.5, 98.5])] for k, v in ratios.items()}
    norms["short"][0] = 0.0
    (out / "norms.json").write_text(json.dumps(norms))
    (out / "judge.json").write_text(json.dumps({"limit": limit}))
    (out / "melody-report.json").write_text(json.dumps(summary, indent=1))
    example = torch.zeros(1, 12, clips[0]["rows"].shape[1])
    axes = {"morae": {1: "count"}, "fits": {1: "count"}}
    torch.onnx.export(net, (example,), str(out / "melody.onnx"), input_names=["morae"], output_names=["fits"], dynamic_axes=axes, dynamo=False)


if __name__ == "__main__":
    main()
