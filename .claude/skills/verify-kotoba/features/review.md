# Review

Grade due cards one at a time until none are left. The next card appears at once, before the grade is saved.

## Sub-features

- `reveal` shows the answer.
- `grade` records もう一度 or 正解 and moves on. No buttons show: the left half of the answer is もう一度 and the right half is 正解.
- `undo` returns the last card.
- `finish` shows 復習完了 when the queue is empty.
- `return` puts a card that becomes due next in line, behind the card on screen.
- `edit` changes the sentence, target or definition of the current card.
- `delete` asks, then hides the current card until it is restored from 削除したカード. It can also mark the word 未習得.
- `popup` shows a word's reading, meaning, history and examples. Choose any word in the sentence, target or definition, or select text.
- `tools` opens 辞書 and 単語帳 over the review without leaving it.

## How to get to it (user POV)

- Choose 復習を始める on the home page.
- Open `/review`.

## Driving it with control

Preconditions: a new session. The home page shows 5 cards due.

- **Start.** `click "復習を始める"`. The first card appears.
- **Reveal.** `press Space`. The answer appears with no grade buttons.
- **Replay.** On a front with a soundwave, `click "例文を再生"`. The soundwave itself is the button: the sound starts again and the answer stays hidden. `press r` does the same. The middle bars move most. The left edge moves only for very low sounds and the right edge only for very high ones.
- **Grade.** `press Space` again, `press 2` or `press 3` for 正解, or `press 1` for もう一度. A green check or red × flashes and the next card appears. No count shows during a review: `click "メニュー"`, then `click "統計"` reads 残り, which drops by one. `press 4` does nothing.
- **Tap.** With `open web --phone`, reveal, then `tap` open space on the left half for もう一度, or the right half for 正解.
- **Undo.** `press Mod+z`. The same card returns and 残り in 統計 goes back up.
- **Finish.** `press Space`, then `press 2`, once per card, until `wait "復習完了"` succeeds. Always run this step after changing review code: an empty queue has no card and has crashed before.
- **Brief failure.** With `eval`, wrap `window.fetch` so the next `/api/today` answers 503 once. From the menu, `click "復習リストを更新"`. The queue is asked for again about a second later and 接続できませんでした never appears.
- **Return.** `press Space`, then `press 1`, and note the card. Stay on the next card for just over a minute. 残り in 統計 goes up by one and the card on screen, revealed or not, doesn't change. Grade it and the noted card appears next.
- **Edit.** On an answer, `click "メニュー"`, `click "カードを編集"`, `click "語義" --role textbox`, `type "テスト"`, then `click "完了"`. The answer shows テスト. `go /review` and reveal again to confirm it was saved.
- **Delete.** On an answer, `click "メニュー"`, then `click "カードを削除"`. カードを削除しますか？ opens. `press Escape` keeps the card. Open it again and `click "削除" --role button`, or `press Enter`, which the dialog focuses first. The next card appears, 残り in 統計 drops by one and the reviews done today don't change. `press Mod+z` brings the same card back. Delete it again, `go /review` and check it stays gone. Repeat on another card with `click "未習得にする" --role switch` first: 単語帳 lists its word under 未習得, and `press Mod+z` returns the earlier state. See [Menu](menu.md) to restore it.
- **Pop-up.** On the 朝 answer, `click "朝" --role button --nth 1`. The dialog 単語の読み shows あさ and its meaning. `click "なった" --role button` shows なる, "to become": words beside the card's own word are read with the whole sentence. `click "用例・履歴"` loads its history, which is 記録なし in a new session. `press Escape` closes it.
- **Definition words.** Edit the card so its definition is `日本語[にほんご]の図書館で食[た]べる。`. Each word is a button, and 食べる opens as one word with its reading still above the kanji.
- **Selection.** Select 夜が in a definition with `eval` and `getSelection().addRange`. The same pop-up opens above the selection with 夜. Selecting inside the pop-up doesn't replace it.
- **Generated card.** With `open web --phone`, turn generated cards on, then grade until a card shows 却下. `click "本" --role button` in its sentence shows ほん.
- **First time only.** On a generated card's answer, `press 2`, then `press Mod+z` and reveal it again. 知っている and 却下 still show. Click 知っている: 残り in 統計 drops by one. `press Mod+z` brings the card back with both. `press 1` instead and wait just over a minute for the card to return: neither shows on its answer.
- **Written word.** Turn generated cards on, then grade until the front shows 書き言葉 above 申し込みには下の紙を用いてください。 The sentence is set in a serif face on a gray panel with 用い underlined, and no sound plays until the reveal.
- **Tools.** `click "メニュー"`, then `click "辞書"` or `click "単語帳"`. A dialog opens and the address stays `/review`. `press Escape` returns to the card.
- **Proof.** `shot review-answer` on an answer and `shot review-finished` at the end.

## Gotchas

- With nothing open, `press Escape` leaves the review for home.
- Generated cards also show 知っている and 却下 under the answer, only the first time they are seen. Turn them on from the [menu](menu.md) first.
- Listening cards show no text before the reveal. Cards for mainly written words are the exception: they always show their sentence.
- Either grade brings a new card back within ten minutes.
- The last undo can't be repeated: the button is disabled until another card is graded.
- Check phone layout with `open web --phone`.
