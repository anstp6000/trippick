"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Dock from "@/app/ui/dock";
import Focus from "@/app/ui/focus";
import Home from "@/app/ui/home";
import { DownloadIcon, HeartIcon, PlusIcon, ShareIcon } from "@/app/ui/icons";
import Overview from "@/app/ui/overview";
import Review from "@/app/ui/review";
import Room from "@/app/ui/room";
import { buildGroups } from "@/lib/groups";
import {
  kakaoExternalUrl,
  readAndroid,
  readAndroidOnServer,
  readInApp,
  readInAppOnServer,
  subscribeNothing,
} from "@/lib/in-app";
import { isPhotoFile, MAX_PHOTOS, readPhotos, sortByTime, type Photo } from "@/lib/photos";
import {
  parsePicks,
  readPicksOnServer,
  readPicksRaw,
  subscribePicks,
  writePicks,
} from "@/lib/picks-store";
import { recordDownload } from "@/lib/record";
import {
  leaveRoom,
  openRoom,
  readRoomId,
  readRoomIdOnServer,
  RoomGoneError,
  sendPicksToRoom,
  subscribeRoom,
} from "@/lib/room";
import { makeZip, ZipTooLargeError } from "@/lib/zip";

type Progress = { done: number; total: number };

type Summary = {
  /** 사용자가 넣은 파일 수 */
  added: number;
  duplicates: number;
  unreadable: number;
  /** 열지 못한 사진 중 아이폰 HEIC 장수 */
  heic: number;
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

const EMPTY_SUMMARY: Summary = { added: 0, duplicates: 0, unreadable: 0, heic: 0 };
const INPUT_ID = "photo-input";
/** 안드로이드에서 사진 고르기 창 대신 파일 창을 여는 입력 칸 (D28) */
const FILES_INPUT_ID = "photo-files-input";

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
  const filesInputRef = useRef<HTMLInputElement>(null);
  const android = useSyncExternalStore(subscribeNothing, readAndroid, readAndroidOnServer);
  /** 주소에 방 번호가 있으면 같이 모으는 방을 보여 준다. 넣어 둔 사진은 그대로 남는다. (D29) */
  const roomId = useSyncExternalStore(subscribeRoom, readRoomId, readRoomIdOnServer);
  /** 사진을 가져온 방. 있으면 고른 사진을 그 방에 올릴 수 있다. (D30) */
  const [sourceRoom, setSourceRoom] = useState<string | null>(null);
  const [sending, setSending] = useState<Progress | null>(null);
  const thumbUrls = useRef<string[]>([]);
  const inApp = useSyncExternalStore(subscribeNothing, readInApp, readInAppOnServer);
  /** 컴퓨터에서 사진 파일을 창 위로 끌고 있는 중인지 */
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  // 화면을 떠날 때 작은 그림이 차지한 메모리를 돌려준다.
  useEffect(() => {
    const urls = thumbUrls.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  async function handleFiles(given: File[]) {
    if (inputRef.current) inputRef.current.value = "";
    if (filesInputRef.current) filesInputRef.current.value = "";
    if (given.length === 0 || progress !== null) return;

    const notes: string[] = [];
    let files = given.filter(isPhotoFile);
    if (files.length < given.length) {
      notes.push(
        `사진이 아닌 파일 ${(given.length - files.length).toLocaleString()}개는 넣지 않았어요`,
      );
    }
    // 넘치는 만큼만 빼고 넣을 수 있는 데까지는 넣는다. (D6)
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) {
      notes.push(
        `${MAX_PHOTOS.toLocaleString()}장까지 넣을 수 있어서 ${(
          files.length - room
        ).toLocaleString()}장은 넣지 않았어요`,
      );
      files = files.slice(0, Math.max(0, room));
    }
    setNotice(notes.length > 0 ? notes.join(". ") : null);
    if (files.length === 0) return;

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
      heic: current.heic + result.heicCount,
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
      // 여러 번 나눠 넣어 3,000을 지나면 기록이 거절되므로 표의 범위 안으로 맞춘다.
      addedCount: Math.min(summary.added, MAX_PHOTOS),
      duplicateCount: Math.min(summary.duplicates, MAX_PHOTOS),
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

  // 고른 사진을 방에 올려 같이 간 사람들이 그 사진만 받게 한다. 끝나면 방 화면으로 간다. (D30)
  async function sendToRoom() {
    const total = pickedPhotos.length;
    if (!sourceRoom || total === 0 || sending || saving) return;
    setSaveError(null);
    setSending({ done: 0, total });
    try {
      const sent = await sendPicksToRoom(
        sourceRoom,
        pickedPhotos.map((photo) => ({ sha: photo.id, file: photo.file })),
        (done, all) => setSending({ done, total: all }),
      );
      if (sent === 0) {
        setSaveError("방에 올리지 못했어요. 다시 눌러 주세요");
        return;
      }
      openRoom(
        sourceRoom,
        sent < total
          ? `고른 사진 ${total.toLocaleString()}장 중 ${sent.toLocaleString()}장을 방에 올렸어요. ${(total - sent).toLocaleString()}장은 올리지 못했어요`
          : `고른 사진 ${sent.toLocaleString()}장을 방에 올렸어요. 링크를 보내면 다 같이 받을 수 있어요`,
      );
    } catch (error) {
      setSaveError(
        error instanceof RoomGoneError
          ? "방이 없거나 지워졌어요. zip으로 받아 주세요"
          : "방에 올리지 못했어요. 인터넷을 확인하고 다시 눌러 주세요",
      );
    } finally {
      setSending(null);
    }
  }

  // 브라우저가 사진 파일 공유를 지원할 때만 공유 버튼을 보여 준다. (D13)
  const canShare =
    reviewing &&
    pickedPhotos.length > 0 &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [pickedPhotos[0].file] });

  // 크게 보기와 고른 사진 화면을 브라우저 기록에 한 칸씩 쌓는다.
  // 폰에서 뒤로 가기를 누르면 사이트를 나가지 않고 그 화면만 닫힌다.
  const depth = (focusGroup >= 0 ? 1 : 0) + (reviewing ? 1 : 0);
  const pushed = useRef(0);
  const skipPop = useRef(false);
  const lastRoom = useRef("");
  useEffect(() => {
    lastRoom.current = roomId;
  }, [roomId]);
  useEffect(() => {
    if (depth > pushed.current) {
      for (let level = pushed.current; level < depth; level += 1) {
        window.history.pushState({ trippick: level + 1 }, "");
      }
    } else if (depth < pushed.current) {
      skipPop.current = true;
      window.history.go(depth - pushed.current);
    }
    pushed.current = depth;
  }, [depth]);
  useEffect(() => {
    function onPop() {
      if (skipPop.current) {
        skipPop.current = false;
        return;
      }
      // 방을 드나드는 뒤로 가기는 방 화면만 바뀐다. 여기서 연 화면은 닫지 않는다.
      const roomNow = readRoomId();
      if (roomNow !== lastRoom.current) {
        lastRoom.current = roomNow;
        return;
      }
      if (pushed.current === 0) return;
      pushed.current -= 1;
      if (reviewing) setReviewing(false);
      else setSpot(null);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  });

  // 크게 보다가 전체 화면으로 돌아오면 방금 보던 묶음이 있는 자리로 간다.
  const lastGroupId = useRef<string | null>(null);
  const focusGroupId = focusGroup >= 0 ? groups[focusGroup].id : null;
  useEffect(() => {
    if (focusGroupId) {
      lastGroupId.current = focusGroupId;
      return;
    }
    const groupId = lastGroupId.current;
    if (!groupId) return;
    // 브라우저가 뒤로 가기 때 스크롤을 맨 위로 되돌린 다음에 옮긴다.
    const frame = window.requestAnimationFrame(() => {
      lastGroupId.current = null;
      document
        .querySelector(`[data-group-id="${groupId}"]`)
        ?.scrollIntoView({ block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusGroupId]);

  // 스크롤 자리는 위에서 직접 정하므로 브라우저가 따로 되돌리지 않게 한다.
  useEffect(() => {
    window.history.scrollRestoration = "manual";
  }, []);

  // 컴퓨터에서는 사진 파일을 창 위로 끌어다 놓아도 된다.
  useEffect(() => {
    function hasFiles(event: DragEvent) {
      return Array.from(event.dataTransfer?.types ?? []).includes("Files");
    }
    function onEnter(event: DragEvent) {
      if (!hasFiles(event) || roomId) return;
      dragDepth.current += 1;
      setDragging(true);
    }
    function onOver(event: DragEvent) {
      if (hasFiles(event)) event.preventDefault();
    }
    function onLeave(event: DragEvent) {
      if (!hasFiles(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    }
    function onDrop(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (roomId) return;
      void handleFiles(Array.from(event.dataTransfer?.files ?? []));
    }
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  });

  /** 방에 모인 사진을 가져와서 바로 묶어 고른다. 방 화면을 닫고 사진을 넣는다. */
  function pickFromRoom(files: File[]) {
    setSourceRoom(roomId);
    leaveRoom();
    void handleFiles(files);
  }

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
        onChange={(event) => handleFiles(Array.from(event.target.files ?? []))}
      />
      {android && (
        // 사진이 아닌 종류를 하나 섞어 두면 안드로이드가 사진 고르기 창(100장까지) 대신 파일 창을 연다.
        // 사진이 아닌 파일은 handleFiles에서 걸러진다.
        <input
          ref={filesInputRef}
          id={FILES_INPUT_ID}
          type="file"
          accept="image/*,text/plain"
          multiple
          className="sr-only"
          disabled={reading}
          onChange={(event) => handleFiles(Array.from(event.target.files ?? []))}
        />
      )}

      {roomId ? (
        <Room key={roomId} roomId={roomId} onPick={pickFromRoom} />
      ) : reading ? (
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
            filesInputId={android ? FILES_INPUT_ID : ""}
            rememberedCount={pickedIds.length}
            onReset={() => writePicks([])}
            inApp={inApp}
            externalUrl={inApp === "kakao" ? kakaoExternalUrl() : ""}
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
          onDone={() => setReviewing(true)}
        />
      ) : (
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-6 pt-5">
          <header className="flex items-center justify-between">
            <p className="text-[17px] font-semibold">트립픽</p>
            <div className="flex items-center gap-2">
              {android && (
                <label
                  htmlFor={FILES_INPUT_ID}
                  className="flex h-9 cursor-pointer items-center rounded-[10px] px-2 text-[13px] font-medium text-sub transition-colors duration-150 ease-soft active:bg-pressed"
                >
                  파일에서 넣기
                </label>
              )}
              <label
                htmlFor={INPUT_ID}
                className="flex h-9 cursor-pointer items-center gap-1 rounded-[10px] bg-raised px-3 text-[13px] font-medium transition-colors duration-150 ease-soft active:bg-pressed"
              >
                <PlusIcon size={16} />
                사진 더 넣기
              </label>
            </div>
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
          {summary.heic > 0 && (
            <p data-testid="heic-note" className="mt-1 text-xs leading-4 text-muted tabular-nums">
              아이폰 HEIC 사진 {summary.heic.toLocaleString()}장은 이 브라우저에서 열 수
              없어요. 아이폰 사파리에서 넣거나 JPG로 바꿔서 넣어 주세요
            </p>
          )}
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
              장은 아직 넣지 않았어요{" "}
              <button
                type="button"
                onClick={() => writePicks(pickedPhotos.map((photo) => photo.id))}
                className="underline underline-offset-2"
              >
                지난 기록 지우기
              </button>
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

      {dragging && !reading && (
        <div
          data-testid="drop-hint"
          className="pointer-events-none fixed inset-0 z-30 grid place-items-center bg-white/90"
        >
          <p className="rounded-2xl border-2 border-dashed border-accent px-10 py-8 text-[17px] font-semibold text-accent">
            여기에 놓으면 사진을 넣어요
          </p>
        </div>
      )}
      {hasPhotos && !reading && !roomId && (
        <Dock picked={pickedPhotos} onOpen={() => setReviewing(true)} />
      )}
      {reviewing && !roomId && (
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
          {sourceRoom && (
            <button
              type="button"
              data-testid="send-picks"
              onClick={sendToRoom}
              disabled={pickedPhotos.length === 0 || saving !== null || sending !== null}
              className="mb-2 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-accent text-base font-semibold tabular-nums text-white transition-[transform,opacity] duration-150 ease-soft active:scale-[0.98] disabled:opacity-40"
            >
              {sending ? (
                `방에 올리는 중 ${sending.done.toLocaleString()} / ${sending.total.toLocaleString()}`
              ) : (
                <>
                  <HeartIcon size={20} />
                  고른 {pickedPhotos.length.toLocaleString()}장 방에 올리기
                </>
              )}
            </button>
          )}
          <button
            type="button"
            data-testid="download"
            onClick={download}
            disabled={pickedPhotos.length === 0 || saving !== null || sending !== null}
            className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-xl text-base tabular-nums transition-[transform,opacity] duration-150 ease-soft active:scale-[0.98] disabled:opacity-40 ${
              sourceRoom ? "bg-raised font-medium" : "bg-accent font-semibold text-white"
            }`}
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
