"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, GridIcon, HeartIcon } from "@/app/ui/icons";
import { formatShortDay, formatTime } from "@/lib/format";
import { getFullUrl, loadFullUrl } from "@/lib/full-url";
import { isBlurry, type Group } from "@/lib/groups";
import type { Photo } from "@/lib/photos";

const ZOOM = 2.5;

type Origin = { x: number; y: number };
type Drag = { x: number; y: number; origin: Origin | null; moved: boolean };

/**
 * 크게 볼 그림 주소. HEIC처럼 따로 풀어야 하는 사진은 푸는 동안 작은 그림을 먼저 보여 준다.
 */
function useFullUrl(photo: Photo): string {
  const [, setLoaded] = useState(0);
  const ready = getFullUrl(photo);
  useEffect(() => {
    if (ready) return;
    let alive = true;
    loadFullUrl(photo).then(
      () => {
        if (alive) setLoaded((count) => count + 1);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [photo, ready]);
  return ready ?? photo.thumbUrl;
}

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** 한 묶음을 크게 보며 비교한다. 사진을 누르면 확대되고, 넘겨도 같은 자리가 확대된 채로 남는다. */
export default function Focus({
  groups,
  groupIndex,
  photoIndex,
  picked,
  onToggle,
  onMove,
  onClose,
  onDone,
}: {
  groups: Group[];
  groupIndex: number;
  photoIndex: number;
  picked: ReadonlySet<string>;
  onToggle: (photoId: string) => void;
  onMove: (groupIndex: number, photoIndex: number) => void;
  onClose: () => void;
  /** 마지막 묶음까지 다 봤을 때 */
  onDone: () => void;
}) {
  const group = groups[groupIndex];
  const photo = group.photos[photoIndex];
  const fullUrl = useFullUrl(photo);
  const count = group.photos.length;

  // 확대한 자리는 같은 묶음 안에서만 이어진다.
  const [zoomState, setZoomState] = useState<{ groupId: string; origin: Origin } | null>(
    null,
  );
  const zoom = zoomState?.groupId === group.id ? zoomState.origin : null;
  const drag = useRef<Drag | null>(null);
  const currentThumb = useRef<HTMLButtonElement>(null);

  function step(delta: number) {
    const nextPhoto = photoIndex + delta;
    if (nextPhoto >= 0 && nextPhoto < count) onMove(groupIndex, nextPhoto);
    else jump(delta);
  }

  function jump(delta: number) {
    const nextGroup = groupIndex + delta;
    if (nextGroup >= 0 && nextGroup < groups.length) onMove(nextGroup, 0);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === " " || event.key === "Enter") {
        // 버튼 위에서 누른 것은 그 버튼이 처리한다.
        if ((event.target as HTMLElement).closest("button")) return;
        onToggle(photo.id);
      } else if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
      else if (event.key === "Escape") {
        if (zoom) setZoomState(null);
        else onClose();
      } else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    currentThumb.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [groupIndex, photoIndex]);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, origin: zoom, moved: false };
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) > 8) start.moved = true;
    if (start.origin && start.moved) {
      // 확대한 채로 끌면 보는 자리가 따라 움직인다.
      const box = event.currentTarget.getBoundingClientRect();
      setZoomState({
        groupId: group.id,
        origin: {
          x: clamp(start.origin.x - (dx / (box.width * (ZOOM - 1))) * 100),
          y: clamp(start.origin.y - (dy / (box.height * (ZOOM - 1))) * 100),
        },
      });
    }
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    drag.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved) {
      if (zoom) {
        setZoomState(null);
      } else {
        const box = event.currentTarget.getBoundingClientRect();
        setZoomState({
          groupId: group.id,
          origin: {
            x: clamp(((event.clientX - box.left) / box.width) * 100),
            y: clamp(((event.clientY - box.top) / box.height) * 100),
          },
        });
      }
    } else if (!start.origin && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      step(dx < 0 ? 1 : -1);
    }
  }

  const isPicked = picked.has(photo.id);
  const when = group.timeUnknown
    ? "찍은 시각 모름"
    : `${formatShortDay(group.takenAt)} ${formatTime(photo.timeEstimated ? group.takenAt : photo.takenAt)}`;

  return (
    <main
      data-testid="focus"
      className="mx-auto flex w-full max-w-3xl flex-1 flex-col pb-4 pt-5"
    >
      <header className="flex items-center justify-between px-4">
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 items-center gap-2 rounded-[10px] bg-raised px-3 text-[13px] font-medium transition-colors duration-150 ease-soft active:bg-pressed"
        >
          <GridIcon size={16} />
          전체
        </button>
        <p data-testid="focus-position" className="text-[13px] tabular-nums text-sub">
          {groupIndex + 1} / {groups.length}
        </p>
      </header>

      <div className="mx-4 mt-3 h-1 overflow-hidden rounded-full bg-raised">
        <div
          className="h-full origin-left rounded-full bg-ink transition-transform duration-300 ease-soft"
          style={{ transform: `scaleX(${(groupIndex + 1) / groups.length})` }}
        />
      </div>

      <div className="mt-3 flex items-baseline justify-between px-4 text-[13px] leading-5 text-sub">
        <p className="font-medium tabular-nums text-ink">{when}</p>
        <p data-testid="focus-count" className="tabular-nums">
          {count > 1 ? `비슷한 사진 ${count}장 중 ${photoIndex + 1}번째` : "1장"}
        </p>
      </div>

      <div
        data-testid="stage"
        data-zoomed={zoom ? "true" : "false"}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
        }}
        className={`relative mx-3 mt-2 aspect-square select-none overflow-hidden rounded-2xl bg-raised sm:aspect-[4/3] ${
          zoom ? "cursor-zoom-out touch-none" : "cursor-zoom-in touch-pan-y"
        }`}
      >
        <div
          className="absolute inset-0 bg-contain bg-center bg-no-repeat transition-transform duration-300 ease-soft"
          style={{
            backgroundImage: `url(${photo.thumbUrl})`,
            transform: zoom ? `scale(${ZOOM})` : "none",
            transformOrigin: zoom ? `${zoom.x}% ${zoom.y}%` : "50% 50%",
          }}
        >
          {/* 원본 파일을 그대로 보여 준다. 브라우저 안의 주소라 next/image를 쓰지 않는다. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={photo.id}
            src={fullUrl}
            alt={photo.name}
            draggable={false}
            decoding="async"
            className="h-full w-full animate-swap object-contain"
          />
        </div>
        {isPicked && (
          <span
            key={`burst-${photo.id}`}
            className="pointer-events-none absolute inset-0 grid animate-burst place-items-center text-white drop-shadow-[0_2px_8px_rgb(0_0_0/0.3)]"
          >
            <HeartIcon size={96} filled />
          </span>
        )}
        <button
          type="button"
          data-testid="heart"
          aria-pressed={isPicked}
          aria-label={isPicked ? "고른 사진에서 빼기" : "이 사진 고르기"}
          onClick={() => onToggle(photo.id)}
          className={`absolute bottom-3 right-3 grid size-12 place-items-center rounded-full shadow-[0_1px_2px_rgb(0_0_0/0.05),0_8px_24px_rgb(0_0_0/0.12)] transition-[transform,background-color,color] duration-150 ease-soft active:scale-90 ${
            isPicked ? "bg-accent text-white" : "bg-white text-ink"
          }`}
        >
          <HeartIcon size={22} filled={isPicked} />
        </button>
        {isBlurry(group, photo) && (
          <span
            data-testid="blurry-tag"
            className="absolute left-3 top-3 rounded-md bg-ink/60 px-2 py-1 text-xs leading-4 text-white"
          >
            흔들린 사진
          </span>
        )}
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto px-4 py-1" data-testid="thumbs">
        {group.photos.map((item, index) => (
          <button
            key={item.id}
            type="button"
            ref={index === photoIndex ? currentThumb : undefined}
            onClick={() => onMove(groupIndex, index)}
            aria-label={`${index + 1}번째 사진`}
            aria-current={index === photoIndex}
            className={`relative size-14 flex-none overflow-hidden rounded-[10px] bg-raised outline-2 outline-offset-2 transition-[outline-color] duration-150 ease-soft ${
              index === photoIndex ? "outline outline-ink" : "outline outline-transparent"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.thumbUrl}
              alt=""
              draggable={false}
              className="h-full w-full object-cover"
            />
            <span
              className={`absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-accent text-white transition-transform duration-150 ease-soft ${
                picked.has(item.id) ? "scale-100" : "scale-0"
              }`}
            >
              <CheckIcon size={10} />
            </span>
          </button>
        ))}
      </div>

      <p className="mt-2 h-4 px-4 text-xs leading-4 text-muted">
        {count > 1 ? "사진을 누르면 확대돼요. 넘겨도 같은 자리를 보여 줘요" : ""}
        <span className="hidden pointer-fine:inline">
          {count > 1 ? ". " : ""}키보드 좌우 화살표로 넘기고 스페이스로 골라요
        </span>
      </p>

      <div className="mt-3 flex gap-2 px-4">
        <button
          type="button"
          onClick={() => jump(-1)}
          disabled={groupIndex === 0}
          className="h-11 flex-1 rounded-xl bg-raised text-sm font-medium transition-[background-color,transform] duration-150 ease-soft active:scale-[0.98] active:bg-pressed disabled:opacity-40"
        >
          이전
        </button>
        {groupIndex === groups.length - 1 ? (
          <button
            type="button"
            data-testid="focus-done"
            onClick={onDone}
            className="h-11 flex-1 rounded-xl bg-ink text-sm font-medium text-white transition-transform duration-150 ease-soft active:scale-[0.98]"
          >
            다 봤어요. 고른 사진 보기
          </button>
        ) : (
          <button
            type="button"
            onClick={() => jump(1)}
            className="h-11 flex-1 rounded-xl bg-raised text-sm font-medium transition-[background-color,transform] duration-150 ease-soft active:scale-[0.98] active:bg-pressed"
          >
            다음
          </button>
        )}
      </div>
    </main>
  );
}
