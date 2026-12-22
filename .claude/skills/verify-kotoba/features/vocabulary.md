# Vocabulary

Search and browse known words, look words up in the dictionary and keep missed expressions.

## Sub-features

- `words-list` lists words with their state.
- `words-search` filters from the header on any page. See [Home](home.md).
- `word-detail` shows one word's history and examples.
- `dictionary` finds entries by Japanese, romaji or English.
- `expressions` saves something you couldn't say.

## How to get to it (user POV)

- Choose 単語帳, or type in the header search.
- Open `/words`, `/words?tab=dictionary` or `/words?tab=expressions`.

## Driving it with control

Preconditions: any session. The library knows 朝 and 雨.

- **List.** `go /words`, then `wait "朝"`.
- **Hover.** `hover "雨 あめ"` and `hover "雨の詳細"` each highlight the whole row. `shot` shows it.
- **Detail.** `click "雨の詳細"`. `snapshot` shows 復習カード and its sentence. `click "一覧に戻る"` returns to the list.
- **Dictionary.** `go "/words?tab=dictionary"`, click the search field shown by `snapshot`, then `type "taberu"` and `wait "食べる"`.
- **Expressions.** `go "/words?tab=expressions"`. `snapshot` shows the form.
- **Proof.** `shot words` and `shot dictionary`.

## Gotchas

- Translation and phrase suggestions need a provider key and show an error here.
- `go` reloads the page. Use `click` to test moving between pages.
