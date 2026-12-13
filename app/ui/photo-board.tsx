"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Dock from "@/app/ui/dock";
import Focus from "@/app/ui/focus";
import Home from "@/app/ui/home";
import { DownloadIcon, PlusIcon, ShareIcon } from "@/app/ui/icons";
import Overview from "@/app/ui/overview";
import Review from "@/app/ui/review";
import { buildGroups } from "@/lib/groups";
import { MAX_PHOTOS, readPhotos, sortByTime, type Photo } from "@/lib/photos";
import {
  parsePicks,
  readPicksOnServer,
  readPicksRaw,
  subscribePicks,
  writePicks,
} from "@/lib/picks-store";
import { recordDownload } from "@/lib/record";
import { makeZip, ZipTooLargeError } from "@/lib/zip";

type Progress = { done: number; total: number };

type Summary = {
  /** 사용자가 넣은 파일 수 */
  added: number;
  duplicates: number;
  unreadable: number;
};

/** 지금 크게 보고 있는 자리. null이면 전체 화면. */
type Spot = { groupId: string; photoId: string } | null;

/** 내려받기를 마친 기록 */
type Finished = { count: number; seconds: number };

function formatElapsed(seconds: number): string {
  return seconds < 60 ? "1분 미만" : `${Math.round(seconds / 60).toLocaleString()}분`;
}

function secondsSince(start: number | null): number {
  return start === null ? 0 : Math.round((Date.now() - start) / 1000);
}

function zipName(count: number): string {
  const now = new Date();
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  return `트립픽_${day}_${count}장.zip`;
}

/** 폰 공유 창으로 한 번에 넘기는 장수 (D13, 가정) */
const SHARE_LIMIT = 30;

const EMPTY_SUMMARY: Summary = { added: 0, duplicates: 0, unreadable: 0 };
const INPUT_ID = "photo-input";

export default function PhotoBoard() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [spot, setSpot] = useState<Spot>(null);
  /** 고른 사진의 지문. 고른 순서대로 쌓이고 브라우저에 저장된다. (D3) */
  const picksRaw = useSyncExternalStore(subscribePicks, readPicksRaw, readPicksOnServer);
  const pickedIds = useMemo(() => parsePicks(picksRaw), [picksRaw]);
  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState<Progress | null>(null);
  const [finished, setFinished] = useState<Finished | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** 처음 사진을 넣은 시각. 걸린 시간을 재는 데 쓴다. */
  const startedAt = useRef<number | null>(null);
  const groups = useMemo(() => buildGroups(photos), [photos]);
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
    if (startedAt.current === null) startedAt.current = Date.now();
    setProgress({ done: 0, total: files.length });
    const knownIds = new Set(photos.map((photo) => photo.id));
    const result = await readPhotos(files, knownIds, (done, total) =>
      setProgress({ done, total }),
    );
    thumbUrls.current.push(...result.photos.map((photo) => photo.thumbUrl));
    setPhotos((current) => sortByTime([...current, ...result.photos]));
    setSummary((current) => ({
      added: current.added + files.length,
      duplicates: current.duplicates + result.duplicateCount,
      unreadable: current.unreadable + result.unreadableCount,
    }));
    setProgress(null);
  }

  const reading = progress !== null;
  const hasPhotos = summary.added > 0;
  const similarGroups = groups.filter((group) => group.photos.length > 1).length;
  const unknownTime = photos.filter((photo) => photo.timeEstimated).length;

  // 사진을 더 넣으면 묶음이 달라질 수 있어서 자리를 번호가 아니라 사진으로 기억한다.
  const focusGroup = spot
    ? groups.findIndex((group) => group.photos.some((photo) => photo.id === spot.photoId))
    : -1;
  const focusPhoto =
    spot && focusGroup >= 0
      ? groups[focusGroup].photos.findIndex((photo) => photo.id === spot.photoId)
      : -1;

  const pickedSet = useMemo(() => new Set(pickedIds), [pickedIds]);
  const pickedPhotos = useMemo(() => {
    const byId = new Map(photos.map((photo) => [photo.id, photo]));
    return pickedIds.flatMap((id) => byId.get(id) ?? []);
  }, [photos, pickedIds]);

  function togglePick(photoId: string) {
    // 화면에 그려진 값이 아니라 저장된 값에서 바로 계산한다. 빠르게 연달아 눌러도 빠지지 않는다.
    const current = parsePicks(readPicksRaw());
    writePicks(
      current.includes(photoId)
        ? current.filter((id) => id !== photoId)
        : [...current, photoId],
    );
  }

  // 고른 사진이 있는 채로 창을 닫으려 하면 브라우저가 한 번 물어본다.
  const hasPicked = pickedPhotos.length > 0;
  useEffect(() => {
    if (!hasPicked) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasPicked]);

  function finish(count: number, method: "zip" | "share") {
    const seconds = secondsSince(startedAt.current);
    setFinished({ count, seconds });
    recordDownload({
      addedCount: summary.added,
      duplicateCount: summary.duplicates,
      groupCount: similarGroups,
      pickedCount: count,
      elapsedSeconds: seconds,
      method,
    });
  }

  async function share() {
    const files = pickedPhotos.map((photo) => photo.file);
    if (files.length === 0 || files.length > SHARE_LIMIT) return;
    setSaveError(null);
    try {
      await navigator.share({ files });
      finish(files.length, "share");
    } catch (error) {
      // 공유 창을 그냥 닫은 것은 실패가 아니다.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setSaveError("공유하지 못했어요. zip으로 받아 주세요");
    }
  }

  async function download() {
    const files = pickedPhotos.map((photo) => photo.file);
    if (files.length === 0 || saving) return;
    setSaveError(null);
    setSaving({ done: 0, total: files.length });
    try {
      const blob = await makeZip(files, (done, total) => setSaving({ done, total }));
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = zipName(files.length);
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      finish(files.length, "zip");
    } catch (error) {
      setSaveError(
        error instanceof ZipTooLargeError
          ? "한 번에 받기에는 사진이 너무 커요. 몇 장을 빼고 나눠서 받아 주세요"
          : "zip을 만들지 못했어요. 다시 눌러 주세요",
      );
    } finally {
      setSaving(null);
    }
  }

  // 브라우저가 사진 파일 공유를 지원할 때만 공유 버튼을 보여 준다. (D13)
  const canShare =
    reviewing &&
    pickedPhotos.length > 0 &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [pickedPhotos[0].file] });

  function showPhoto(photoId: string) {
    setSpot({ groupId: "", photoId });
    setReviewing(false);
    window.scrollTo({ top: 0 });
  }

  function moveTo(groupIndex: number, photoIndex: number) {
    const group = groups[groupIndex];
    setSpot({ groupId: group.id, photoId: group.photos[photoIndex].id });
    window.scrollTo({ top: 0 });
  }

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
          <Home
            inputId={INPUT_ID}
            rememberedCount={pickedIds.length}
            onReset={() => writePicks([])}
          />
          {notice && <Notice text={notice} />}
        </>
      ) : focusGroup >= 0 ? (
        <Focus
          groups={groups}
          groupIndex={focusGroup}
          photoIndex={focusPhoto}
          picked={pickedSet}
          onToggle={togglePick}
          onMove={moveTo}
          onClose={() => setSpot(null)}
        />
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
              ` 같은 사진 ${summary.duplicates.toLocaleString()}장은 한 장으로 모았어요.`}
            {summary.unreadable > 0 &&
              ` 열지 못한 사진 ${summary.unreadable.toLocaleString()}장`}
          </p>
          <p
            data-testid="group-summary"
            className="mt-1 text-[13px] leading-5 text-sub tabular-nums"
          >
            사진 {photos.length.toLocaleString()}장, 비슷한 사진 묶음{" "}
            {similarGroups.toLocaleString()}개
          </p>
          {unknownTime > 0 && (
            <p className="mt-1 text-xs leading-4 text-muted tabular-nums">
              찍은 시각이 없는 사진 {unknownTime.toLocaleString()}장은 닮은 사진 옆에
              붙이거나 맨 아래에 모았어요. 카톡에서 원본으로 받으면 시간 순이 맞아요
            </p>
          )}
          {pickedIds.length > pickedPhotos.length && (
            <p data-testid="missing-picks" className="mt-1 text-xs leading-4 text-muted tabular-nums">
              지난번에 고른 사진 중 {(pickedIds.length - pickedPhotos.length).toLocaleString()}
              장은 아직 넣지 않았어요
            </p>
          )}
          {notice && <Notice text={notice} />}

          {groups.length > 0 && (
            <button
              type="button"
              onClick={() => moveTo(0, 0)}
              className="mt-4 h-11 rounded-xl bg-ink text-sm font-medium text-white transition-transform duration-150 ease-soft active:scale-[0.98]"
            >
              처음부터 한 묶음씩 크게 보기
            </button>
          )}

          <Overview
            groups={groups}
            picked={pickedSet}
            onToggle={togglePick}
            onOpen={(index) => moveTo(index, 0)}
          />
        </main>
      )}

      {hasPhotos && !reading && (
        <Dock picked={pickedPhotos} onOpen={() => setReviewing(true)} />
      )}
      {reviewing && (
        <Review
          picked={pickedPhotos}
          onRemove={togglePick}
          onShow={showPhoto}
          onClose={() => setReviewing(false)}
        >
          {finished && !saving && (
            <p data-testid="done" className="mb-2 text-center text-sm tabular-nums">
              {finished.count.toLocaleString()}장을 받았어요. 걸린 시간{" "}
              {formatElapsed(finished.seconds)}
            </p>
          )}
          {saveError && (
            <p role="alert" className="mb-2 text-center text-[13px] text-danger">
              {saveError}
            </p>
          )}
          <button
            type="button"
            data-testid="download"
            onClick={download}
            disabled={pickedPhotos.length === 0 || saving !== null}
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-accent text-base font-semibold tabular-nums text-white transition-[transform,opacity] duration-150 ease-soft active:scale-[0.98] disabled:opacity-40"
          >
            {saving ? (
              `zip 만드는 중 ${saving.done.toLocaleString()} / ${saving.total.toLocaleString()}`
            ) : (
              <>
                <DownloadIcon size={20} />
                원본 {pickedPhotos.length.toLocaleString()}장 zip으로 받기
              </>
            )}
          </button>
          {canShare && (
            <button
              type="button"
              data-testid="share"
              onClick={share}
              disabled={pickedPhotos.length === 0 || pickedPhotos.length > SHARE_LIMIT}
              className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-raised text-sm font-medium transition-[transform,background-color,opacity] duration-150 ease-soft active:scale-[0.98] active:bg-pressed disabled:opacity-40"
            >
              <ShareIcon size={18} />
              {pickedPhotos.length > SHARE_LIMIT
                ? `공유는 ${SHARE_LIMIT}장까지. zip으로 받아 주세요`
                : "공유하기"}
            </button>
          )}
          <p className="mt-2 text-center text-xs leading-4 text-muted">
            사진을 다시 압축하지 않아요. 해상도와 용량이 원본과 같아요
          </p>
        </Review>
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
