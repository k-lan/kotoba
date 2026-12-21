import { useMemo, type ReactNode } from "react";
import { PlayIcon } from "@phosphor-icons/react/Play";
import { Button } from "../../ui.tsx";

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
  children: ReactNode;
}

export function ReviewMedia({ audio, audioPending, image, imagePending, play, children }: Props) {
  const scene = useMemo(() => (image ? imageSource(image) : undefined), [image]);
  const framed = !!scene || imagePending;
  return (
    <div
      data-scene={framed ? "" : undefined}
      className={
        "relative shrink-0 empty:hidden " +
        (framed ? "w-[min(72vw,39dvh,300px)] overflow-hidden rounded-panel has-[img[hidden]]:w-auto" : "")
      }
    >
      {imagePending && <span role="status" aria-label="画像を読み込み中" className="skeleton block aspect-video w-full rounded-panel" />}
      {scene && (
        <img
          ref={scene}
          className="ui-enter block aspect-video w-full object-cover"
          id="scene"
          alt=""
          draggable={false}
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
      {(audio || audioPending) && (
        <div
          data-playback=""
          className={
            "flex items-center gap-1 " +
            (framed
              ? "absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 via-black/45 to-transparent px-1 pt-7 pb-0.5 pr-2 text-ink [img[hidden]~&]:static [img[hidden]~&]:bg-none [img[hidden]~&]:p-0 [img[hidden]~&]:text-ink"
              : "")
          }
        >
          <Button
            size="icon"
            variant="ghost"
            className={"touch-manipulation p-3 disabled:opacity-40 " + (framed ? "text-current hover:bg-ink/15 hover:text-current" : "text-oak")}
            id="play"
            onClick={play}
            disabled={!audio}
            aria-label="例文を再生"
            aria-keyshortcuts="R"
          >
            <PlayIcon weight="fill" className="pointer-events-none size-full" />
          </Button>
          {children}
        </div>
      )}
    </div>
  );
}
