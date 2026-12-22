# Review

Grade due cards one at a time until none are left. The next card appears at once, before the grade is saved.

## Sub-features

- `reveal` shows the answer.
- `grade` records もう一度, 難しい, 正解 or 簡単 and moves on.
- `undo` returns the last card.
- `finish` shows 復習完了 when the queue is empty.

## How to get to it (user POV)

- Choose 復習を始める on the home page.
- Open `/review`.

## Driving it with control

Preconditions: a new session. The home page shows 5 cards due.

- **Start.** `click "復習を始める"`. The first card appears.
- **Reveal.** `press Space`. The four grades appear with their intervals.
- **Grade.** `press Space` again for 正解, or `press 1` to `press 4`. The count at the top drops by one.
- **Undo.** `press Mod+z`. The count goes back up and the same card returns.
- **Finish.** `press Space`, then `press 4`, once per card, until `wait "復習完了"` succeeds. Always run this step after changing review code: an empty queue has no card and has crashed before.
- **Proof.** `shot review-answer` on an answer and `shot review-finished` at the end.

## Gotchas

- Listening cards show no text before the reveal.
- Only 簡単 clears a new card for the day. The other grades bring it back within ten minutes.
- The last undo can't be repeated: the button is disabled until another card is graded.
- Check phone layout with `open web --phone`.
