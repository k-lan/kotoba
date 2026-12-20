import { useMemo } from "react";
import { ImageIcon, PlayIcon } from "@phosphor-icons/react";

function imageSource(file: File) {
  return (element: HTMLImageElement) => {
    const url = URL.createObjectURL(file);
    element.src = url;
    return () => URL.revokeObjectURL(url);
  };
}

interface Props {
  audio: File | null | undefined;
  image: File | null | undefined;
  imagePending: boolean;
  hideImage: boolean;
  hint: () => void;
  loaded: () => void;
  play: () => void;
}

export function ReviewMedia({ audio, image, imagePending, hideImage, hint, loaded, play }: Props) {
  const scene = useMemo(() => (image ? imageSource(image) : undefined), [image]);
  return (
    <div className="contents group-[.revealed]:relative group-[.revealed]:block group-[.revealed]:shrink-0">
      {hideImage && (imagePending || image) && (
        <button
          className="grid size-11 place-items-center rounded-full bg-white/10 backdrop-blur-xl hover:bg-white/20"
          aria-label="画像をヒントにする"
          onClick={hint}
        >
          <ImageIcon size={22} />
        </button>
      )}
      {!hideImage && imagePending && (
        <span
          role="status"
          aria-label="画像を読み込み中"
          className="aspect-video w-[min(48%,180px)] max-h-[25dvh] rounded-xl bg-white/10 motion-safe:animate-pulse group-[.revealed]:max-h-[22dvh] group-[.revealed]:w-[min(64vw,255px)]"
        />
      )}
      {!hideImage && scene && (
        <img
          ref={scene}
          onLoad={loaded}
          className="max-h-[min(25dvh,max(0px,100%_-_132px))] w-[min(48%,180px)] rounded-xl object-contain group-[.revealed]:max-h-[22dvh] group-[.revealed]:w-auto group-[.revealed]:max-w-[min(64vw,255px)] [@media(max-height:450px)]:group-[.listening]:max-h-[90%]"
          id="scene"
          alt=""
          draggable={false}
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
      {audio && (
        <button
          className="mt-auto grid size-20 place-items-center rounded-full bg-white/10 p-5 text-white shadow-lg backdrop-blur-lg hover:bg-white/15 group-[.revealed]:size-11 group-[.revealed]:p-2.5 group-[.revealed]:[:is(img:not([hidden]),span)+&]:absolute group-[.revealed]:[:is(img:not([hidden]),span)+&]:right-2 group-[.revealed]:[:is(img:not([hidden]),span)+&]:bottom-2 group-[.revealed]:[:is(img:not([hidden]),span)+&]:bg-black/45"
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
