# Vocabulary

Search and browse known words, look words up in the dictionary and keep missed expressions.

## Sub-features

- `words-list` lists words with their state.
- `word-detail` shows one word's history and examples.
- `words-search` filters from the header on any page. 単語帳のみ hides dictionary words that you don't have.
- `words-pages` moves through the list 50 words at a time.
- `dictionary` finds entries by Japanese, romaji or English.
- `dictionary-cards` marks words that you have a card for with a カード badge in every word list, and lists those cards in the word's entry.
- `dictionary-state` shows 学習中, 習得済み or 未習得 beside a dictionary word that is in your 単語帳, in lists and in its entry.
- `expressions` saves something you couldn't say. The large 語彙 and 言えなかった表現 counts above the list switch between the two. 練習候補 narrows the notes to terms worth practising.

## How to get to it (user POV)

- Choose 単語帳, or type in the header search.
- Open `/words`, `/words?tab=dictionary` or `/words?tab=expressions`.

## Driving it with control

Preconditions: any session. The library knows 朝 and 雨.

- **List.** `go /words`, then `wait "朝"`.
- **Hover.** `hover "雨 あめ"` and `hover "雨の詳細"` each highlight the whole row. `shot` shows it.
- **Detail.** `click "雨の詳細"`. `snapshot` shows 復習カード and its sentence. `click "一覧に戻る"` returns to the list.
- **Search.** On `/words`, focus the header search and `type "umbrella"`. `wait "単語帳にはありません"`, then `click "辞書も検索"` lists 傘. Typed from `/`, the dictionary is included from the start.
- **Words outside 単語帳.** On `/words`, search for 雨年賀. 雨 is listed and `wait "辞書にもあります：年賀"` names the words you don't have. Click that button: they join the list and 単語帳のみ turns off.
- **New card.** On `/words`, search for 内臓 and `wait "単語帳にはありません"`. Use `eval` to post a form with `ja` 内臓が痛い。 and `target` 内臓 to `/api/create`, then dispatch `kotoba-card-created` on `window`, as the Mac app does. `wait "内臓の詳細"` succeeds without a reload and the row says 学習中. Post the returned `receipt` as JSON to `/api/create/undo` and dispatch the event again: the row disappears.
- **Kanji candidates.** Choosing 怠ける for a typed なまける can empty the field and fill it again at once. From `/`, focus the header search, `type "なまける"` and `wait "怠ける"`. Then use `eval` to set the field to an empty string and to 怠ける through the native `value` setter, with a bubbling `input` event after each and no pause between. `snapshot` still shows the 怠ける dictionary entry, not the whole 単語帳. Repeat on `/words?tab=dictionary`.
- **Pages.** The sample has two words, so no page controls show. Add over 50 with `eval` posting to `/api/words/choice`, reload, then `click "次のページ"`.
- **Dictionary.** `go "/words?tab=dictionary"`, click the search field shown by `snapshot`, then `type "taberu"` and `wait "食べる"`. Open the entry and click a word in 例文: the word pop-up opens. Its 辞書 button opens that word.
- **Your cards.** In the dictionary, `type "買う"` and `wait "買う"`: the row has カード beside Common. `press Enter`. `click "カード1枚を見る"` scrolls to 自分のカード, and `click "昨日、新しい本を買いました。"` opens the card with its picture and audio. Its heading and row also say 学習中. Look up 本 too: it has no badge or card, because 本 is only in that card's sentence. In a review, the card being reviewed is left out.
- **Expressions.** On `/words`, `click "言えなかった表現" --role radio`. The counts stay in place, the chosen one turns brown and the form shows, because the list is empty. Fill in the English and `click "保存のみ"` to open the saved note, then `click "リストに戻る"`. The count is now 1. `click "練習候補"` shows the practice terms and a second click returns to the notes. `click "語彙" --role radio` returns to the words, with no expressions above them. Switching to 言えなかった表現 clears a header search.
- **Proof.** `shot words` and `shot dictionary`.

## Gotchas

- Translation and phrase suggestions need a provider key and show an error here.
- `go` reloads the page. Use `click` to test moving between pages.
- `open web` serves styles before they are minified, and minifying has broken a fade before. After changing `src/scroll-fade.css` or a scroll animation, run `./run check`, then load `.build/web/assets/index-*.css` into the page with `eval` and look at the list at rest and scrolled.
