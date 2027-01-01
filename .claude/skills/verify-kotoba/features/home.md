# Home and navigation

The home page shows what is due, the last seven days and the newest cards. The header moves between pages and searches from any of them.

## Sub-features

- `home-count` shows cards left and reviews done today.
- `home-recent` lists the newest cards and opens one in place. Words in the open card show the word pop-up.
- `home-videos` suggests videos by how much of them you'd understand.
- `nav` moves between 今日 and 単語帳. ⌘1 and ⌘2 do the same in the Mac app.
- `links` opens YouTube, a video file or the form for a handwritten card. Mac app only.
- `resume` lists the paused video under 続きを見る. Mac app only.
- `update` shows アップデート in the header when the Mac app needs a new build. Mac app only.
- `nav-search` searches words and the dictionary from the header.

## How to get to it (user POV)

- Open the app, or choose 今日.
- Open `/`.

## Driving it with control

Preconditions: a new session. Five cards are due and three were added recently.

- **Count.** `wait "復習を始める"`. `snapshot` shows 5 left and 0 / 5 済み.
- **Recent card.** `click "昨日、新しい本を買いました。"`. `snapshot` shows its picture, audio player, 買う and the definition. `click "本" --role button` shows its pop-up. `press Escape`, then click the row again to close it.
- **Videos.** `wait "おすすめの動画"`. Four rows show, the first at 96% ちょうどいい. `click "おすすめをすべて見る"` shows all six and the Jiten credit. `click "映画" --role radio` leaves two films, and `click "すべて" --role radio` brings the rest back. `click "見本の空"` shows its new words, 好き and 興味なし. `click "好き"` fills the heart. `click "興味なし"` removes the row. `click "雨の朝に散歩する"` has 見る too, which opens the video in the Mac app and a new tab on the website.
- **Search.** `click "検索" --role searchbox`, then `type "朝"`. The page moves to `/words` and lists 朝 with its meaning.
- **Navigate.** `click "単語帳" --role link`, then `click "今日" --role link`.
- **Menu position.** メニュー stays in exactly the same place on `/`, `/words` and `/review`. Compare `eval "JSON.stringify(document.querySelector('#menu').getBoundingClientRect())"` on each, at phone and desktop size.
- **Links.** In `open app`, `snapshot` shows YouTube, 動画ファイル and 手入力でカードを作る, and no 続きを見る. `click "手入力でカードを作る"`, type a sentence and save it: `wait "カードを保存しました"`, and the card is first in the list. `press Mod+z` removes it. Open the form again: `tap 40,400`, in the gray area, closes it. So do × and `press Escape`.
- **Resume.** See [Mine YouTube](mine-youtube.md) and [Mine an MKV](mine-mkv.md).
- **Update.** In a session opened with `open app --update`, `wait "アップデート"`, then `click` it. The button reads 準備中…, then `wait "再起動して更新"`. `click` that: the session ends, and the last line of `.build/control/updated.log` is `desktop:install --reopen`.
- **Proof.** `shot home` with a recent card open.

## Gotchas

- `--update` uses a stand-in repository and build, so nothing is installed. Replacing and reopening the app needs a packaged build.
- すべて見る appears only with more than three recent cards. Save one in `open app` first.
- 済み counts reviews, so it changes after grading, not after opening a card.
- Check the header with `open web --phone` too. Search moves to its own row. Keep text fields at 16px or larger: iPhones zoom in on focus below that. `eval "getComputedStyle(document.querySelector('#omnibox')).fontSize"` is `16px`.
