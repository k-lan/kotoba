# Home and navigation

The home page shows what is due, the last seven days and the newest cards. The header moves between pages and searches from any of them.

## Sub-features

- `home-count` shows cards left and reviews done today.
- `home-recent` lists the newest cards and opens one in place. Words in the open card show the word pop-up.
- `nav` moves between 今日, 採集 and 単語帳. 採集 appears only in the Mac app.
- `nav-search` searches words and the dictionary from the header.

## How to get to it (user POV)

- Open the app, or choose 今日.
- Open `/`.

## Driving it with control

Preconditions: a new session. Five cards are due and three were added recently.

- **Count.** `wait "復習を始める"`. `snapshot` shows 5 left and 0 / 5 済み.
- **Recent card.** `click "昨日、新しい本を買いました。"`. `snapshot` shows its picture, audio player, 買う and the definition. `click "本" --role button` shows its pop-up. `press Escape`, then click the row again to close it.
- **Search.** `click "検索" --role searchbox`, then `type "朝"`. The page moves to `/words` and lists 朝 with its meaning.
- **Navigate.** `click "単語帳" --role link`, then `click "今日" --role link`.
- **Proof.** `shot home` with a recent card open.

## Gotchas

- すべて見る appears only with more than three recent cards. Save one in `open app` first.
- 済み counts reviews, so it changes after grading, not after opening a card.
- Check the header with `open web --phone` too. Search moves to its own row. Keep text fields at 16px or larger: iPhones zoom in on focus below that. `eval "getComputedStyle(document.querySelector('#omnibox')).fontSize"` is `16px`.
