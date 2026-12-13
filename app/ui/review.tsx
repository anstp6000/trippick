"use client";

import { useEffect } from "react";
import { CloseIcon } from "@/app/ui/icons";
import type { Photo } from "@/lib/photos";

/** 받기 전에 고른 사진만 모아서 확인한다. 여기서 빼거나 다시 크게 볼 수 있다. */
export default function Review({
  picked,
  onRemove,
  onShow,
  onClose,
  children,
}: {
  picked: Photo[];
  onRemove: (photoId: string) => void;
  onShow: (photoId: string) => void;
  onClose: () => void;
  /** 아래쪽 받기 버튼 자리 */
  children?: React.ReactNode;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="고른 사진"
      data-testid="review"
      className="fixed inset-0 z-20 flex animate-rise flex-col bg-white"
    >
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-4 pb-2 pt-5">
        <h2 className="text-[17px] font-semibold tabular-nums">
          고른 사진 {picked.length.toLocaleString()}장
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="grid size-9 place-items-center rounded-[10px] bg-raised transition-colors duration-150 ease-soft active:bg-pressed"
        >
          <CloseIcon size={18} />
        </button>
      </header>

      <div className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 pb-4">
        {picked.length === 0 ? (
          <p className="mt-10 text-center text-sm text-muted">고른 사진이 없어요</p>
        ) : (
          <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {picked.map((photo) => (
              <li key={photo.id} className="relative">
                <button
                  type="button"
                  onClick={() => onShow(photo.id)}
                  aria-label={`${photo.name} 크게 보기`}
                  className="block aspect-square w-full overflow-hidden rounded-[10px] bg-raised"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.thumbUrl}
                    alt={photo.name}
                    className="h-full w-full object-cover"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(photo.id)}
                  aria-label={`${photo.name} 빼기`}
                  className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-ink/60 text-white transition-transform duration-150 ease-soft active:scale-90"
                >
                  <CloseIcon size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {children && (
        <div className="border-t border-line">
          <div className="mx-auto w-full max-w-3xl px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
