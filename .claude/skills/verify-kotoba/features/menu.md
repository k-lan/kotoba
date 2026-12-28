# Menu

メニュー holds statistics, generated cards, review settings, appearance and sign-out. It is in the header and on the review page.

## Sub-features

- `menu-stats` opens 統計, with study time by activity and the week's reviews.
- `menu-generated` opens 自動作成カード, to add, reject or make cards.
- `menu-deleted` opens 削除したカード, to restore deleted cards.
- `menu-refresh` reloads the queue with 復習リストを更新.
- `menu-prompt` switches 音声付きカード between 音声から and 単語から.
- `menu-theme` sets 外観 to システム, ライト or ダーク.
- `menu-shake` turns 振って取り消す オン or オフ. Phones with a motion sensor only. Others never see it, and a refused sensor shows センサーを利用できません.
- `menu-logout` signs out with ログアウト.

During a review the menu also has カードを編集, カードを削除, 辞書 and 単語帳. See [Review](review.md).

## How to get to it (user POV)

- Choose メニュー at the top right of any page.

## Driving it with control

Preconditions: a new session. Four generated cards are waiting and generation is off.

- **Statistics.** `click "メニュー"`, `click "統計"`, then `snapshot`. Grade a card first to see the numbers change. 学習時間 lists 視聴, 復習, 採集 and 辞書. Under a minute shows 1分未満. While YouTube is open, click 今日 first to reach メニュー. Watching and mining need the Mac app: see [Mine YouTube](mine-youtube.md). `press Escape` closes it.
- **Reject a generated card.** `click "メニュー"`, `click "自動作成カード"`, `wait "待機中のカード"`, then `click "却下" --nth 1`. The button becomes 元に戻す and the card stays listed until the dialog closes.
- **Use generated cards.** `click "復習に加える" --role switch`. 待機中のカード drops to 0枚. `press Escape`: home shows the waiting cards added to the count, 9 instead of 5, or 8 after one rejection.
- **Deleted cards.** `click "メニュー"`, `click "削除したカード"`. A new session shows 削除したカードはありません。 Delete a card in a [review](review.md) first, then open it again: the card is listed. `click "元に戻す"` empties the list. `press Escape`: the count is back to what it was.
- **Prompt.** `click "メニュー"`, `click "音声付きカード"`. Open the menu again: the label has changed to 単語から.
- **Theme.** `click "メニュー"`, `click "ダーク"`. `eval "document.documentElement.dataset.theme"` is `dark`. The menu stays open, so choose システム to put it back.
- **Refresh.** `click "メニュー"`, `click "復習リストを更新"`. The count stays the same. With 復習に加える on, grade a card first: the count drops by one and refreshing adds no new card, because the day's new cards are set once.
- **Proof.** `shot stats`, `shot generated` and `shot dark`.

## Gotchas

- Reject before turning 復習に加える on. Afterwards nothing is waiting.
- 5枚作成 needs a provider key and fails here.
- ログアウト and 振って取り消す can't be fully tested here. Signing back in needs a passkey, and shaking needs a phone.
