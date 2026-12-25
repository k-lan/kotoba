# Pitch accent

発音 shows one reading and plays one of two words that share it. You choose the pitch line you heard. Every answer is saved with its word, recording, choice and timing.

## Sub-features

- `pitch-pair` offers the flat line and the line with a drop, and shows both words after the answer.
- `pitch-correct` moves on by itself after about a second.
- `pitch-compare` stops after a miss. Either word plays when chosen.
- `pitch-result` lists the missed pairs, which play when clicked, and updates 最近の正答率.
- `pitch-skip` removes a pair with 音声がおかしい. The answer to it no longer counts.
- `pitch-time` adds the time to 統計 as 発音.

## How to get to it (user POV)

- Choose 発音 at the top, or press ⌘3 in the Mac app.
- Open `/pitch`.

## Driving it with control

Preconditions: a new session. The pairs and recordings are the real ones.

- **Answer.** `go /pitch`, `wait "始める"`, `click "始める"`. `press 0` or `press 1` answers. A few pairs use 2 instead of 1.
- **Correct.** `snapshot` shows 正解 and both words. Two seconds later it shows a new reading.
- **Miss.** `snapshot` shows 不正解, 次へ and 音声がおかしい. `press 0` and `press 1` play the words without changing the score. `press Space` moves on.
- **Finish.** `click "終了"`. The score counts every answer. 最近の正答率 and 今日 match it.
- **Skip.** After a miss, `click "音声がおかしい"`. The next question appears and the miss leaves the score.
- **Time.** `click "メニュー"`, `click "統計"`. 発音 is no longer 0分.
- **Proof.** `shot pitch` after a miss. `errors` is empty.

## Gotchas

- The session is silent, so the recordings always need the user's ears. To prove one starts and isn't cut off, use `eval` to record calls to `HTMLMediaElement.prototype.play` and `pause`.
- A click in the first quarter second after opening the page can be lost, because the page transition still covers it. `sleep 1` before `click "始める"`.
