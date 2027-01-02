# Mine YouTube

The Mac app opens YouTube with its own subtitles and saves lines as cards.

## Sub-features

- `yt-captions` shows Japanese captions over the video.
- `yt-understood` shows how much of the video you'd understand.
- `yt-save` records the line and saves a card.
- `yt-undo` removes the saved card.
- `yt-mark` changes a word's color and state with `1` to `4`.
- `yt-phrases` gives every dictionary phrase a meaning.
- `yt-rare` colors unknown words oak instead of green when they are not common.
- `yt-time` adds playing and mining time to 統計.
- `yt-keep` keeps the Japanese captions of every video opened.
- `yt-resume` returns to the video after reviews, and after quitting.
- `yt-menu` opens the subtitle menu and transcript.

## How to get to it (user POV)

- Choose YouTube on 今日. After leaving, YouTube or the row under 続きを見る returns to the video.
- Find the video with YouTube's own search or history. The top bar's search is for words, and typing in it leaves YouTube for 単語帳.

## Driving it with control

Preconditions: `open app`. Without `--live`, every YouTube address shows the sample video.

- **Open.** `go https://www.youtube.com/watch?v=sample_A-12`. Add `--view youtube` to every later command except `cards`. `wait "字幕とカード" --view youtube` succeeds when the overlay is ready.
- **Estimate.** `wait "理解" --view youtube` finds the share, its label and the number of new words beside the launcher. It hides with YouTube's own controls once eight seconds have passed. The stand-in page never hides its controls, so run `eval "document.querySelector('#movie_player').classList.add('ytp-autohide')" --view youtube` and it goes. Remove the class afterwards.
- **Pick a line.** `seek 5.5 --view youtube`. `wait "駅の前で友達を待っています" --view youtube` confirms the line.
- **Resume.** Play the video for a few seconds, then `click "今日" --role link` in the main view. `eval "document.querySelector('video').paused" --view youtube` is `true`, and 続きを見る lists Sample video at that time. Playing it with `eval` while hidden pauses it again at once. Click the row: the same video returns, still paused. Then `go https://www.youtube.com/`, `click "今日" --role link` and click the row: the address has `v=` and `t=`.
- **Save.** `press q --view youtube`, then `press 1 --view youtube` if it asks for a word, then `wait "カードを保存しました" --view youtube`. Saving replays the line, so it takes about four seconds.
- **Check.** `cards` lists it first with source `youtube:sample_A-12`.
- **Word state.** Select a green word before saving. A few seconds after the save it loses its green, and searching for it in 単語帳 lists it as 学習中. Undo turns it green again.
- **Choose.** With no word selected, `press q --view youtube` on a line with several coloured words asks どの単語のカードにしますか？ and lists them. `press 2 --view youtube` saves the second one, and the message names it. `press 0 --view youtube` saves with an empty target and definition. `press Escape --view youtube` saves nothing. On a line with one coloured word, `q` saves it without asking.
- **Meaning.** Click a word in the line, then `press q --view youtube`. The new card in `cards` has the word as target and its reading and English meaning as definition.
- **Undo.** `press Mod+z --view youtube`. About a second later, `cards` no longer lists it.
- **Mark.** In a session opened with `--slow`, `hover` a green word in the line and `press 3`. `shot` straight away shows it white, before the three-second save ends, and another ten seconds later still does. `press 1` turns it green again at once.
- **Mark the only one.** With no word under the pointer, `seek` to a line with one coloured word and `press 3`: the 習得済み message names it, its color goes and the video stays at the same time. Hovering it and `press 1` brings the color back.
- **Dictionary.** Click a word, then `click "友達を辞書で調べる" --view youtube`. YouTube hides and 辞書 opens on the word in the main view. Closing it with `press Escape` brings back the same video, still paused.
- **Phrases.** `seek 23.5 --view youtube`, then click 何もなかった: the pop-up says "there is nothing", not 該当なし.
- **Rare words.** `seek 16.5 --view youtube`, then `shot`: 文字起こし is oak and 内容 is green, in the line and in the transcript.
- **Time.** Play the video for over 70 seconds, looping it with `seek 0 --view youtube` if it ends. `seek` pauses the video and Space doesn't play the stand-in, so resume with `eval "document.querySelector('video').play()" --view youtube`. Then `eval "fetch('/api/stats',{method:'POST'}).then(r=>r.json()).then(d=>d.at(-1))"` in the main view shows `watching` near 60000. Pause, click a word, leave it open for a few seconds and wait for the next minute: `mining` rises. Paused with nothing open adds nothing.
- **Edit.** `press e --view youtube` opens the editor. `tap 30,300 --view youtube`, in the gray area, closes it and the video stays paused.
- **Transcript.** `press g --view youtube` shows all seven lines.
- **Fades.** At `--size 780x560`, with the transcript open, `shot` shows its lines fading into the panel edge instead of being cut off.
- **Kept captions.** With `--live`, open a video that has Japanese captions. Within about ten seconds `captions/<video id>.json` in that copy's data folder holds `title`, `automatic`, `cues` and `savedMs`. Without `--live` nothing is saved, because the sample video isn't on YouTube.
- **Proof.** `shot youtube-saved --view youtube`.

## Gotchas

- In the transcript, a click on a word shows its meaning. Only the time beside it jumps. `click` hits the middle of the line, so to jump, click the line, `press Escape`, then `press Enter`.
- The estimate needs at least 50 words of subtitles, so a very short video shows none.
- With no caption on screen, `q` opens the editor on the last five seconds instead of saving.
- Leave the sample before 13 seconds to see it under 続きを見る. A video within ten seconds of its end counts as finished.
- The stand-in page ignores `t=` and starts at 0:00.
- The stand-in page has no YouTube controls, ads or navigation. Use `--live` for those, and say so in the report.
- Captions come from a fake yt-dlp unless `--live` is set.
- AI字幕 and 再生成 upload audio and cost money as soon as they are chosen. Never choose them. The estimate beside them is safe to check.
