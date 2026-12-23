"""How close the sounds of a recording are to native speech, whoever is speaking.

0 is an average native clip and most fall between -1 and 1. It rewards clear, easily
recognised sounds, noise lowers it, and one recording says little. So it is for following one person's
progress over many recordings.
"""

from pathlib import Path

import numpy as np

from .align import FRAME, RATE, loudness
from .pitch import Track

LAYERS = (3, 6, 9, 12)
HIGH_VOICE = 160
FEWEST = 8
EDGE = RATE // 2


def device() -> str:
    import torch

    return "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"


def tidy(audio: np.ndarray) -> np.ndarray:
    """Cut the silence around the speech and add the same amount to every clip, since it moves the score."""
    level = loudness(audio)
    speech = np.flatnonzero(level > np.percentile(level, 95) - 30)
    if not len(speech):
        return audio
    audio = audio[speech[0] * FRAME : (speech[-1] + 1) * FRAME]
    return np.pad(audio / (np.sqrt(np.mean(audio**2)) + 1e-6) * 0.05, EDGE)


class Sounds:
    """States and phone guesses at the moments the model hears a phone."""

    def __init__(self, folder: str):
        from transformers import AutoFeatureExtractor, HubertForCTC

        self.prepare = AutoFeatureExtractor.from_pretrained(folder)
        self.model = HubertForCTC.from_pretrained(folder).to(device()).eval()
        self.blank = self.model.config.pad_token_id

    def __call__(self, audio: np.ndarray) -> dict | None:
        import torch

        audio = tidy(audio)
        batch = self.prepare(audio, sampling_rate=RATE, return_tensors="pt").to(device())
        with torch.inference_mode():
            out = self.model(**batch, output_hidden_states=True)
            chances = out.logits[0].float().softmax(-1).cpu().numpy()
            states = {i: out.hidden_states[i][0].float().cpu().numpy() for i in LAYERS}
        sounds = np.delete(chances, self.blank, axis=1)
        best = sounds.argmax(1)
        heard = np.flatnonzero(chances.argmax(1) != self.blank)
        heard = np.array([i for i in heard if i == 0 or i - 1 not in heard or best[i] != best[i - 1]], dtype=int)
        if len(heard) < FEWEST:
            return None
        sure = sounds[heard] / sounds[heard].sum(1, keepdims=True)
        return {
            "phones": best[heard],
            "states": {i: s[heard].astype("float16") for i, s in states.items()},
            "certainty": float(np.mean(np.log(sure.max(1)))),
            "entropy": float(-np.mean(np.sum(sure * np.log(sure + 1e-9), axis=1))),
            "rate": len(heard) / ((len(audio) - 2 * EDGE) / RATE),
        }


class Likeness:
    def __init__(self, saved: Path, model: str):
        self.saved = dict(np.load(saved))
        self.means = dict(zip(self.saved["phones"].tolist(), self.saved["means"], strict=True))
        self.sounds = Sounds(model)

    def __call__(self, audio: np.ndarray, pitch: Track) -> float | None:
        found = self.sounds(audio)
        if not found or np.isnan(pitch.middle):
            return None
        z = (found["states"][9].astype("float32") - self.saved["middle"]) @ self.saved["parts"].T
        away = [v - self.means[p] for v, p in zip(z, found["phones"].tolist(), strict=True) if p in self.means]
        if len(away) < FEWEST - 2:
            return None
        far = -float(np.mean([v @ self.saved["inverse"] @ v for v in away]))
        usual = self.saved["usual"][int(pitch.middle > HIGH_VOICE)]
        return float(np.mean((np.array([far, -found["entropy"], found["certainty"]]) - usual[:, 0]) / usual[:, 1]))
