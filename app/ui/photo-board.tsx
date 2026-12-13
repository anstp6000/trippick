"use client";

import { useEffect, useRef, useState } from "react";
import Home from "@/app/ui/home";
import { PlusIcon } from "@/app/ui/icons";
import { MAX_PHOTOS, readPhotos, type Photo } from "@/lib/photos";

type Progress = { done: number; total: number };

type Summary = {
  /** 사용자가 넣은 파일 수 */
  added: number;
  duplicates: number;
  unreadable: number;
};

const EMPTY_SUMMARY: Summary = { added: 0, duplicates: 0, unreadable: 0 };
const INPUT_ID = "photo-input";

export default function PhotoBoard() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const thumbUrls = useRef<string[]>([]);

  // 화면을 떠날 때 작은 그림이 차지한 메모리를 돌려준다.
  useEffect(() => {
    const urls = thumbUrls.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  async function handleFiles(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (inputRef.current) inputRef.current.value = "";
    if (files.length === 0) return;

    if (photos.length + files.length > MAX_PHOTOS) {
      setNotice(
        `한 번에 ${MAX_PHOTOS.toLocaleString()}장까지 넣을 수 있어요. 지금 ${(
          photos.length + files.length
        ).toLocaleString()}장이라서 넣지 않았어요`,
      );
      return;
    }

    setNotice(null);
    setProgress({ done: 0, total: files.length });
    const knownIds = new Set(photos.map((photo) => photo.id));
    const result = await readPhotos(files, knownIds, (done, total) =>
      setProgress({ done, total }),
    );
    thumbUrls.current.push(...result.photos.map((photo) => photo.thumbUrl));
    setPhotos((current) => [...current, ...result.photos]);
    setSummary((current) => ({
      added: current.added + files.length,
      duplicates: current.duplicates + result.duplicateCount,
      unreadable: current.unreadable + result.unreadableCount,
    }));
    setProgress(null);
  }

  const reading = progress !== null;
  const hasPhotos = summary.added > 0;

  return (
    <>
      <input
        ref={inputRef}
        id={INPUT_ID}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        disabled={reading}
        onChange={(event) => handleFiles(event.target.files)}
      />

      {reading ? (
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4">
          <p role="status" className="text-center text-[15px] text-sub">
            <span className="block text-[32px] font-semibold leading-10 tabular-nums text-ink">
              {progress.done.toLocaleString()} /{" "}
              {progress.total.toLocaleString()}장
            </span>
            사진을 읽는 중이에요
          </p>
          <div className="mt-6 h-1 overflow-hidden rounded-full bg-raised">
            <div
              className="h-full origin-left rounded-full bg-ink transition-transform duration-300 ease-soft"
              style={{
                transform: `scaleX(${progress.done / Math.max(1, progress.total)})`,
              }}
            />
          </div>
        </main>
      ) : !hasPhotos ? (
        <>
          <Home inputId={INPUT_ID} />
          {notice && <Notice text={notice} />}
        </>
      ) : (
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-6 pt-5">
          <header className="flex items-center justify-between">
            <p className="text-[17px] font-semibold">트립픽</p>
            <label
              htmlFor={INPUT_ID}
              className="flex h-9 cursor-pointer items-center gap-1 rounded-[10px] bg-raised px-3 text-[13px] font-medium transition-colors duration-150 ease-soft active:bg-pressed"
            >
              <PlusIcon size={16} />
              사진 더 넣기
            </label>
          </header>

          <p
            data-testid="summary"
            className="mt-3 text-[13px] leading-5 text-sub tabular-nums"
          >
            {summary.added.toLocaleString()}장을 넣었어요.
            {summary.duplicates > 0 &&
              ` 같은 사진 ${summary.duplicates.toLocaleString()}장을 뺐어요.`}
            {summary.unreadable > 0 &&
              ` 열지 못한 사진 ${summary.unreadable.toLocaleString()}장`}
          </p>
          {notice && <Notice text={notice} />}

          <ul
            data-testid="photo-grid"
            className="mt-4 grid animate-rise grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6"
          >
            {photos.map((photo) => (
              <li
                key={photo.id}
                className="aspect-square overflow-hidden rounded-[10px] bg-raised"
              >
                {/* 브라우저 안에서 만든 작은 그림이라 next/image를 쓰지 않는다. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.thumbUrl}
                  alt={photo.name}
                  className="h-full w-full object-cover"
                />
              </li>
            ))}
          </ul>
        </main>
      )}
    </>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <p
      role="alert"
      className="mx-auto mt-3 w-full max-w-3xl px-4 text-[13px] leading-5 text-danger"
    >
      {text}
    </p>
  );
}
