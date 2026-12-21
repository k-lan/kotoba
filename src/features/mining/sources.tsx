import { ArrowRightIcon } from "@phosphor-icons/react/ArrowRight";
import { FilmStripIcon } from "@phosphor-icons/react/FilmStrip";
import { PencilSimpleIcon } from "@phosphor-icons/react/PencilSimple";
import { YoutubeLogoIcon } from "@phosphor-icons/react/YoutubeLogo";
import { Button } from "../../ui.tsx";

interface Props {
  choose: () => void;
  write: () => void;
}

const source =
  "group min-h-28 flex-1 flex-col items-start gap-1.5 rounded-panel bg-surface px-5 py-5 text-left hover:bg-track motion-safe:enabled:active:scale-[.99] sm:min-h-36 sm:px-7";
const heading = "mb-2 flex w-full items-center justify-between text-oak sm:mb-4";
const arrow = (
  <ArrowRightIcon
    size={22}
    className="text-subtle transition-transform group-hover:translate-x-1 group-hover:text-oak"
  />
);

export function Sources({ choose, write }: Props) {
  return (
    <section aria-labelledby="sourceHeading">
      <h1 id="sourceHeading" className="sr-only">
        例文を集める
      </h1>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-5">
        <Button id="watch" className={source} onClick={() => window.kotoba?.navigate("youtube")}>
          <span className={heading}>
            <YoutubeLogoIcon size={32} />
            {arrow}
          </span>
          <span className="text-xl font-semibold">YouTube</span>
        </Button>
        <Button id="chooseMovie" className={source} onClick={choose}>
          <span className={heading}>
            <FilmStripIcon size={32} />
            {arrow}
          </span>
          <span className="text-xl font-semibold">動画ファイル</span>
        </Button>
      </div>
      <Button id="writeCard" variant="ghost" className="mt-3 -ml-3 px-3 text-sm text-subtle" onClick={write}>
        <PencilSimpleIcon size={18} />
        手入力でカードを作る
      </Button>
    </section>
  );
}
