export function WordChooser({ words, answer }: { words: string[]; answer: (word?: string) => void }) {
  return (
    <div id="wordChooser" role="dialog" aria-label="カードにする単語" popover="manual" ref={node => node?.showPopover()}
      onClick={event => event.stopPropagation()}>
      <p>どの単語のカードにしますか？</p>
      <div>
        {words.map((word, i) => (
          <button key={word} type="button" aria-keyshortcuts={i < 9 ? String(i + 1) : undefined} onClick={() => answer(word)}>
            {i < 9 && <small aria-hidden="true">{i + 1}</small>}{word}
          </button>
        ))}
      </div>
      <div>
        <button type="button" className="quiet" aria-keyshortcuts="0" onClick={() => answer("")}>単語なしで保存</button>
        <button type="button" className="quiet" aria-keyshortcuts="Escape" onClick={() => answer()}>キャンセル</button>
      </div>
    </div>
  );
}
