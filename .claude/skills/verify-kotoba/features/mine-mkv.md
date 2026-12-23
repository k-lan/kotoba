# Mine an MKV

Open a video with subtitles, pick a line and save it as a card with its audio and a picture.

## Sub-features

- `mkv-open` loads the video and subtitles.
- `mkv-save` saves the current line with one key.
- `mkv-undo` removes the saved card.
- `mkv-mark` changes a word's color and state with `1` to `4`.
- `mkv-rare` colors unknown words oak instead of green when they are not common.
- `mkv-time` adds playing and mining time to 統計.
- `mkv-edit` previews the card before saving.

## How to get to it (user POV)

- Choose 採集, then the video button, or drop a file on the page.
- Open `/mine`.

## Driving it with control

Preconditions: `open app`. FFmpeg and ffprobe are installed.

- **Open.** `click "採集"`, then `load`. The sample has four spoken lines, starting at 1, 5, 9 and 13 seconds, and a silent one at 16.
- **Pick a line.** `seek 5.5`. `wait "駅の前で友達を待っています"` confirms the line. `snapshot` lists subtitles word by word.
- **Save.** `press q`, then `press 1` if it asks for a word, then `wait "カードを保存しました"`.
- **Check.** `cards` lists the sentence first, with `audio`, `image` and source `mkv`.
- **Choose.** With no word selected, `press q` on a line with several coloured words asks どの単語のカードにしますか？ and lists them. `press 2` saves the second one, and the message names it. `press 0` saves with an empty target and definition. `press Escape` saves nothing. On a line with one coloured word, `q` saves it without asking.
- **Meaning.** Click a word in the line, then `press q`. The new card in `cards` has the word as target and its reading and English meaning as definition.
- **Undo.** `press Mod+z`, then `wait "取り消しました"`. `cards` no longer lists it.
- **Mark.** In a session opened with `--slow`, find a word with `data-unknown` using `eval`, `hover` it and `press 3`. Its `data-unknown` and the 習得済み message change at once, not after the three-second save, and stay that way ten seconds later. `press 1` brings the color back at once. If the save fails, the color returns and the message says 保存できませんでした。.
- **Dictionary.** Click a word in the line, then `click "友達を辞書で調べる"`. The 辞書 dialog opens on the word over the paused video. `press Escape` returns to the video, and Space plays it only after that.
- **Rare words.** `seek 16.5` shows 文字起こしの内容です。, a line without speech. `eval` finds `data-unknown="rare"` on 文字起こし and an empty `data-unknown` on 内容. `press g` lists the line with the same marks. `shot` shows oak and green in both.
- **Time.** Play for a few seconds, `press Space`, click a word and wait five seconds, then close the video. `eval "fetch('/api/stats',{method:'POST'}).then(r=>r.json()).then(d=>d.at(-1))"` shows both `watching` and `mining` close to the time spent. Leaving 採集 saves whatever is left.
- **Edit.** `press e` opens the editor with the sentence. `press Escape` closes it.
- **Fades.** At `--size 780x560`, `press e`, then scroll with `eval "document.querySelector('#editor form').scrollTop = 60"`. `shot` shows the fields fading at the top and bottom while the panel stays solid. `.panel-body` and `.meaning-body` are the scrolling parts of the 字幕 panel and the word meaning.
- **Proof.** `shot mkv-saved` straight after saving.

## Gotchas

- `cards` starts with three sample cards. Compare before and after.
- The sample's first three sentences are also sample cards, but with different audio, so both can be saved.
- Word checking needs a provider key. Without one the local splitter is used, which is expected.
- The website has no mining, so `open web` can't test it.
