# Mine an MKV

Open a video with subtitles, pick a line and save it as a card with its audio and a picture.

## Sub-features

- `mkv-open` loads the video and subtitles.
- `mkv-understood` shows how much of the video you'd understand.
- `mkv-resume` keeps the video open and paused while you review.
- `mkv-save` saves the current line with one key.
- `mkv-undo` removes the saved card.
- `mkv-mark` changes a word's color and state with `1` to `4`.
- `mkv-rare` colors unknown words oak instead of green when they are not common.
- `mkv-phrases` gives every dictionary phrase a meaning.
- `mkv-time` adds playing and mining time to 統計.
- `mkv-edit` previews the card before saving.

## How to get to it (user POV)

- Choose 動画ファイル on 今日, or drop a file on the links or recent cards. The video opens at `/mine`. Without one, `/mine` shows 今日.

## Driving it with control

Preconditions: `open app`. FFmpeg and ffprobe are installed.

- **Open.** On 今日, `load`. The sample has four spoken lines, starting at 1, 5, 9 and 13 seconds, and silent ones at 16, 17, 20 and 23.
- **Estimate.** `wait "理解"` finds the share, its label and the number of new words over the video. It stays at least eight seconds after it appears, hides with the controls while the video plays and returns with them.
- **Pick a line.** `seek 5.5`. `wait "駅の前で友達を待っています"` confirms the line. `snapshot` lists subtitles word by word.
- **Resume.** `seek 9.5`, then `click "今日に戻る"`. 続きを見る lists the file at 0:09, and the top bar is at the top of the window with no gap above it. `press q` and `press Space` do nothing to the video there. `click "復習を始める"`, `press Space`, `press Space`, `press Escape`, then click the file: it is paused at 9.5 with the same line. `menu CmdOrCtrl+1` also leaves. The × beside the file closes it and the row disappears.
- **Save.** `press q`, then `press 1` if it asks for a word, then `wait "カードを保存しました"`.
- **Check.** `cards` lists the sentence first, with `audio`, `image` and source `mkv`.
- **Choose.** With no word selected, `press q` on a line with several coloured words asks どの単語のカードにしますか？ and lists them. `press 2` saves the second one, and the message names it. `press 0` saves with an empty target and definition. `press Escape` saves nothing. On a line with one coloured word, `q` saves it without asking.
- **Meaning.** Click a word in the line, then `press q`. The new card in `cards` has the word as target and its reading and English meaning as definition.
- **Undo.** `press Mod+z`, then `wait "取り消しました"`. `cards` no longer lists it.
- **Mark.** In a session opened with `--slow`, find a word with `data-unknown` using `eval`, `hover` it and `press 3`. Its `data-unknown` and the 習得済み message change at once, not after the three-second save, and stay that way ten seconds later. `press 1` brings the color back at once. If the save fails, the color returns and the message says 保存できませんでした。.
- **Mark the only one.** With no word under the pointer, `seek` to a line with one coloured word and `press 3`: the 習得済み message names it and its color goes. `press 3` again does nothing. On a line with two coloured words, `press 3` changes nothing until one is hovered and marked, and then marks the other once the pointer leaves the line. With the pointer on another word, `press 3` marks that word instead. Hovering the marked word and `press 1` brings its color back.
- **Dictionary.** Click a word in the line, then `click "友達を辞書で調べる"`. The 辞書 dialog opens on the word over the paused video. `press Escape` returns to the video, and Space plays it only after that.
- **Rare words.** `seek 16.5` shows 文字起こしの内容です。, a line without speech. `eval` finds `data-unknown="rare"` on 文字起こし and an empty `data-unknown` on 内容. `press g` lists the line with the same marks. `shot` shows oak and green in both.
- **Phrases.** `seek 23.5` shows また何もなかったみたいに手を出す。. Click 何もなかった: the pop-up shows 何もない with なにもない and "there is nothing", not 該当なし.
- **Time.** Play for a few seconds, `press Space`, click a word and wait five seconds, then leave the video. `eval "fetch('/api/stats',{method:'POST'}).then(r=>r.json()).then(d=>d.at(-1))"` shows both `watching` and `mining` close to the time spent. Leaving the video saves whatever is left. Paused in the background adds nothing.
- **Edit.** `press e` opens the editor with the sentence. `press Escape` closes it. Open it again: `tap 20,300`, in the gray area, closes it and the video stays paused. `press f` first and both still work in full screen.
- **Fades.** At `--size 780x560`, `press e`, then scroll with `eval "document.querySelector('#editor .scroll-fade').scrollTop = 60"`. `shot` shows the fields fading at the top and bottom while the panel and its title stay solid. `.panel-body` and `.meaning-body` are the scrolling parts of the 字幕 panel and the word meaning.
- **Proof.** `shot mkv-saved` straight after saving.

## Gotchas

- `cards` starts with three sample cards. Compare before and after.
- The sample's first three sentences are also sample cards, but with different audio, so both can be saved.
- Word checking needs a provider key. Without one the local splitter is used, which is expected.
- The website has no mining, so `open web` can't test it.
