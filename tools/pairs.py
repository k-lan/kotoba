"""Pick minimal pairs whose recordings clearly show the listed pitch accents.

python tools/pairs.py candidates.json recordings/ clips/

candidates.json holds [word, reading, drop, file] rows. drop is the beat before the fall, or 0 for none.
Prints the pairs that pass and writes their clips, trimmed and levelled. Both words of a pair come from a deep
voice or both from a high one, so the voice never gives the answer away. Needs numpy and ffmpeg.
"""
import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

RATE, FRAME, HOP, PEAKS = 16000, 1024, 160, 6
SHORTEST, LONGEST = RATE // 600, RATE // 65
WINDOW = np.hanning(FRAME)
SELF = np.fft.irfft(abs(np.fft.rfft(WINDOW, 2 * FRAME)) ** 2)[:FRAME]
SELF /= SELF[0]
BINS = np.fft.rfftfreq(FRAME, 1 / RATE)
SPEECH = (BINS > 200) & (BINS < 3500)
DEEP = 12 * np.log2(160 / 100)


def beats(reading):
    return re.findall("[ぁ-ゖァ-ヺー][ゃゅょャュョァィゥェォ]?", reading)


KANA = dict(zip("あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽっ",
                "a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no ha hi fu he ho ma mi mu me mo ya yu yo "
                "ra ri ru re ro wa wo n ga gi gu ge go za ji zu ze zo da di du de do ba bi bu be bo pa pi pu pe po q".split()))


def romaji(reading):
    parts = []
    for beat in beats(reading):
        first = KANA[beat[0]]
        if len(beat) > 1:
            first = first[:-1] + ("" if first in ("shi", "chi", "ji") else "y") + "auo"["ゃゅょ".index(beat[1])]
        parts.append(first)
    return "".join(parts)


def samples(path):
    command = ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(command, capture_output=True, check=True).stdout, np.float32)


def track(sound):
    padded = np.pad(sound, FRAME // 2)
    count = 1 + (len(padded) - FRAME) // HOP
    frames = padded[np.arange(FRAME)[None] + HOP * np.arange(count)[:, None]]
    frames = (frames - frames.mean(1, keepdims=True)) * WINDOW
    energy = np.sqrt((abs(np.fft.rfft(frames))[:, SPEECH] ** 2).sum(1))
    match = np.fft.irfft(abs(np.fft.rfft(frames, 2 * FRAME)) ** 2)[:, :FRAME]
    match = match / (match[:, :1] + 1e-9) / SELF
    pitch, score = np.zeros((count, PEAKS)), np.full((count, PEAKS), -1.0)
    for i in range(count):
        row = match[i, SHORTEST:LONGEST + 2]
        tops = np.where((row[1:-1] > row[:-2]) & (row[1:-1] >= row[2:]) & (row[1:-1] > .25))[0] + 1
        for j, top in enumerate(tops[np.argsort(-(row[tops] - .0004 * tops))][:PEAKS]):
            before, peak, after = row[top - 1:top + 2]
            shift = .5 * (before - after) / (before - 2 * peak + after - 1e-12)
            pitch[i, j] = 12 * np.log2(RATE / (SHORTEST + top + shift) / 100)
            score[i, j] = peak - .0004 * (SHORTEST + top)
    cost = np.where(score > -1, 1 - score, 9)
    total, back = cost[0].copy(), np.zeros((count, PEAKS), int)
    for i in range(1, count):
        voiced = (score[i - 1][:, None] > -1) & (score[i][None] > -1)
        steps = total[:, None] + np.minimum(.12 * abs(pitch[i - 1][:, None] - pitch[i][None]), 1) * voiced
        back[i], total = steps.argmin(0), steps.min(0) + cost[i]
    best, path, sure = int(total.argmin()), np.zeros(count), np.zeros(count)
    for i in range(count - 1, -1, -1):
        path[i], sure[i], best = pitch[i, best], score[i, best], back[i, best]
    return path, sure, energy


def measure(sound, count):
    """Median pitch of each beat in semitones above 100 Hz, with the word's start and end in seconds."""
    path, sure, energy = track(sound)
    floor = max(.05 * energy.max(), min(3 * np.percentile(energy, 10), .2 * energy.max()))
    loud = np.where(energy > floor)[0]
    parts = np.split(loud, np.where(np.diff(loud) > 25)[0] + 1)
    word = max(parts, key=lambda part: energy[part].sum())
    start, end = word[0], word[-1] + 1
    if not .08 < (end - start) / 100 / count < .4:
        return None
    voiced = sure[start:end] > .45
    if voiced.mean() < .45:
        return None
    heard = path[start:end]
    middle = np.median(heard[voiced])
    voiced &= abs(heard - middle) < 14
    beat = (np.arange(end - start) + .5) / (end - start) * count
    values = [heard[voiced & (beat >= i) & (beat < i + 1)] for i in range(count)]
    if any(len(value) < 3 for value in values):
        return None
    return [float(np.median(value)) for value in values], float(middle), start / 100, end / 100


def clear(drop, pitch):
    """A flat word rises and stays up. A word with a drop ends at least 2.5 semitones below its peak, and drops from the first beat never rise."""
    if not drop:
        rise = pitch[1] - pitch[0]
        return rise >= (0 if len(pitch) == 2 else -.8) and max(pitch[1:]) - pitch[-1] <= 2 and pitch[-1] - pitch[0] >= -1.5
    if drop == 1 and pitch[1] - pitch[0] > 1.2:
        return False
    if drop > 1 and max(pitch[drop - 1], pitch[min(drop, len(pitch) - 1)]) - pitch[0] < 1:
        return False
    return max(pitch[:drop + 1] if drop < len(pitch) - 1 else pitch[:drop]) - pitch[-1] >= 2.5


def fall(pitch):
    return pitch[0] - pitch[-1]


def main(candidates, recordings, clips):
    found = defaultdict(list)
    for word, reading, drop, file in json.loads(Path(candidates).read_text()):
        measured = measure(samples(Path(recordings) / file), len(beats(reading)))
        if measured and clear(drop, measured[0]):
            found[reading].append((drop, word, file, *measured))
    Path(clips).mkdir(parents=True, exist_ok=True)
    chosen = []
    for reading, words in sorted(found.items()):
        pairs = [(fall(b[3]) - fall(a[3]), a, b) for a in words for b in words
                 if a[0] < b[0] and (a[4] < DEEP) == (b[4] < DEEP) and fall(b[3]) - fall(a[3]) >= 4]
        if not pairs:
            continue
        _, *pair = max(pairs, key=lambda found: found[0])
        chosen.append([reading, *([word, drop, file, [round(p - pitch[0], 1) for p in pitch]] for drop, word, file, pitch, *_ in pair)])
        for drop, word, file, _, _, start, end in pair:
            sound = samples(Path(recordings) / file)
            part = sound[int(max(0, start - .08) * RATE):int((end + .12) * RATE)]
            level = 20 * np.log10(np.sqrt(np.mean(part ** 2)))
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(max(0, start - .08)), "-i", str(Path(recordings) / file), "-t", str(end - start + .2),
                            "-af", f"volume={min(-20 - level, -1 - 20 * np.log10(abs(part).max())):.1f}dB", "-ac", "1", "-ar", "24000", "-b:a", "48k",
                            str(Path(clips) / f"{romaji(reading)}-{drop}.mp3")], check=True)
    print(json.dumps(chosen, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:])
