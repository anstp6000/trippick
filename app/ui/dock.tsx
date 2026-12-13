import type { Photo } from "@/lib/photos";

/** 화면 아래에 늘 붙어 있는 "고른 사진" 줄. 누르면 고른 사진을 모아 보는 화면이 열린다. */
export default function Dock({
  picked,
  onOpen,
}: {
  picked: Photo[];
  onOpen: () => void;
}) {
  const recent = picked.slice(-5);
  return (
    <div className="sticky bottom-0 z-10 border-t border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <button
          type="button"
          onClick={onOpen}
          disabled={picked.length === 0}
          aria-label="고른 사진 모아 보기"
          className="flex h-11 min-w-0 flex-1 items-center"
        >
          {picked.length === 0 ? (
            <span className="text-[13px] text-muted">고른 사진이 여기 쌓여요</span>
          ) : (
            <span className="flex items-center" data-testid="tray">
              {recent.map((photo, index) => (
                <span
                  key={photo.id}
                  className={`size-9 flex-none animate-pop overflow-hidden rounded-lg border-2 border-white bg-raised ${
                    index > 0 ? "-ml-3" : ""
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.thumbUrl} alt="" className="h-full w-full object-cover" />
                </span>
              ))}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onOpen}
          disabled={picked.length === 0}
          data-testid="picked-count"
          className="h-11 flex-none rounded-xl bg-accent px-5 text-sm font-semibold tabular-nums text-white transition-[transform,opacity] duration-150 ease-soft active:scale-[0.98] disabled:opacity-40"
        >
          {picked.length.toLocaleString()}장 받기
        </button>
      </div>
    </div>
  );
}
