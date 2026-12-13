"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_PHOTOS, readPhotos, type Photo } from "@/lib/photos";

type Progress = { done: number; total: number };

type Summary = {
  /** 사용자가 넣은 파일 수 */
  added: number;
  duplicates: number;
  unreadable: number;
};

const EMPTY_SUMMARY: Summary = { added: 0, duplicates: 0, unreadable: 0 };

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
        ).toLocaleString()}장이라서 넣지 않았어요.`,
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
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">트립픽</h1>
        <p className="text-base">
          여행 사진을 한 번에 넣으면 겹치는 사진은 빼고, 보낼 사진만 빠르게
          고를 수 있어요.
        </p>
        <p className="text-sm text-foreground/70">
          사진은 내 브라우저 밖으로 나가지 않아요. 몇 장을 골랐는지 숫자만
          기록해요.
        </p>
      </header>

      <section className="flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          id="photo-input"
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          disabled={reading}
          onChange={(event) => handleFiles(event.target.files)}
        />
        <label
          htmlFor="photo-input"
          className={`rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background ${
            reading ? "opacity-50" : "cursor-pointer"
          }`}
        >
          {hasPhotos ? "사진 더 넣기" : "사진 고르기"}
        </label>
        {reading && (
          <p role="status" className="text-sm">
            {progress.done.toLocaleString()} /{" "}
            {progress.total.toLocaleString()}장 읽는 중
          </p>
        )}
      </section>

      {notice && (
        <p role="alert" className="text-sm text-red-600">
          {notice}
        </p>
      )}

      {hasPhotos && !reading && (
        <p data-testid="summary" className="text-sm">
          {summary.added.toLocaleString()}장을 넣었어요.
          {summary.duplicates > 0 &&
            ` 같은 사진 ${summary.duplicates.toLocaleString()}장을 뺐어요.`}
          {summary.unreadable > 0 &&
            ` 열지 못한 사진 ${summary.unreadable.toLocaleString()}장`}
        </p>
      )}

      {photos.length > 0 && (
        <ul
          data-testid="photo-grid"
          className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-6"
        >
          {photos.map((photo) => (
            <li key={photo.id} className="aspect-square overflow-hidden rounded">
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
      )}
    </main>
  );
}
