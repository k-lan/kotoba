# Pitch accent

発音 plays recordings of words from the deck and asks whether the pitch drops. Every answer is saved with its word, recording, choice and timing.

## Sub-features

- `pitch-drop` asks 下がらない or 下がる.
- `pitch-place` (hidden) shows one line per possible drop. Two-beat words are left out. See `offered` in `src/features/pitch/pitch.tsx`.
- `pitch-result` lists the missed words, which play again when clicked, and updates 最近の正答率.
- `pitch-skip` removes a bad recording with 音声がおかしい. The answer to it no longer counts.
- `pitch-time` adds the time to 統計 as 発音.

## How to get to it (user POV)

- Choose 発音 at the top, or press ⌘3 in the Mac app.
- Open `/pitch`.

## Driving it with control

Preconditions: a new session. The sample has 13 words. Their recordings are hums at two pitches, not speech.

- **Answer.** `go /pitch`, `wait "始める"`, `click "始める"`. `press 0` or `press 1` answers. `snapshot` shows 正解 or 不正解, the word, where it drops and the meaning. `press Space` moves on, and `press r` plays the word again.
- **Finish.** `click "終了"`. The score counts only the answered words. 最近の正答率 and 今日 match them.
- **Place.** Hidden: the page shows no どこで？. After adding `"place"` to `offered`, `click "どこで？"`, then `click "始める"`. A three-beat word has three choices and a four-beat word has four.
- **Skip.** After an answer, `click "音声がおかしい"`. It becomes この音声は今後出ません. Finish: the word isn't in the score or in later rounds.
- **Time.** `click "メニュー"`, `click "統計"`. 発音 is no longer 0分.
- **Proof.** `shot pitch` after an answer. `errors` is empty.

## Gotchas

- Only recordings listed in `worker/checked.ts` play. A new sample word needs its key there, or it never appears.
- The session is silent, so real recordings always need the user's ears.
- A word with several listed accents is left out, unless they sound the same without a particle, such as 端 (はし).
- A click in the first quarter second after opening the page can be lost, because the page transition still covers it. `sleep 1` before `click "始める"`.
