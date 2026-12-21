import { useMemo } from "react";
import { PlayIcon } from "@phosphor-icons/react/Play";

function imageSource(file: File) {
  return (element: HTMLImageElement) => {
    const url = URL.createObjectURL(file);
    element.src = url;
    void element.decode().catch(() => undefined);
    return () => URL.revokeObjectURL(url);
  };
}

interface Props {
  audio: File | null | undefined;
  image: File | null | undefined;
  imagePending: boolean;
  audioPending: boolean;
  play: () => void;
}

export function ReviewMedia({ audio, audioPending, image, imagePending, play }: Props) {
  const scene = useMemo(() => (image ? imageSource(image) : undefined), [image]);
  return (
    <div className="relative shrink-0 empty:hidden">
      {imagePending && (
        <span role="status" aria-label="画像を読み込み中"
          className="skeleton block aspect-video w-[min(64vw,39dvh,255px)] rounded-xl"
        />
      )}
      {scene && (
        <img
          ref={scene}
          className="ui-enter aspect-video w-[min(64vw,39dvh,255px)] rounded-xl object-contain"
          id="scene"
          alt=""
          draggable={false}
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
      {audioPending && !imagePending && !scene && <span className="skeleton block size-11" />}
      {audio && (
        <button
          className="grid size-11 place-items-center rounded-full bg-white/10 p-2.5 text-white backdrop-blur-lg hover:bg-white/15 [:is(img:not([hidden]),span)+&]:absolute [:is(img:not([hidden]),span)+&]:right-2 [:is(img:not([hidden]),span)+&]:bottom-2 [:is(img:not([hidden]),span)+&]:bg-black/45"
          id="play"
          onClick={play}
          aria-label="例文を再生"
          aria-keyshortcuts="R"
        >
          <PlayIcon weight="fill" className="size-full" />
        </button>
      )}
    </div>
  );
}
