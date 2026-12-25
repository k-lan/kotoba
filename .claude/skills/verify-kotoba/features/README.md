# Feature map

Each file says what a feature does, how a user reaches it, how to drive it and what proves it works. Start from a new session unless a file says otherwise.

- [Home and navigation](home.md): the due count, recent cards, page links and header search
- [Menu](menu.md): statistics, generated cards, prompt, appearance and sign-out
- [Review](review.md): grading cards to an empty queue, undo, editing and word pop-ups
- [Mine an MKV](mine-mkv.md): opening a video, saving a card, undo and the editor
- [Mine YouTube](mine-youtube.md): the overlay on a YouTube page in the Mac app
- [Pitch accent](pitch.md): the listening trainer and its scores
- [Vocabulary](vocabulary.md): the word list, search and dictionary

`tests/feature-map.test.mjs` fails when a page, a `/words` tab, a menu item or a header link is missing here, or when a file isn't in this list. It can't tell whether the steps still work. Run them.
