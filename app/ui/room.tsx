"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DownloadIcon, HeartIcon, LockIcon, PlusIcon, ShareIcon } from "@/app/ui/icons";
import { formatShortDay } from "@/lib/format";
import { readAndroid, readAndroidOnServer, subscribeNothing } from "@/lib/in-app";
import {
  downloadFromRoom,
  leaveRoom,
  loadRoom,
  readRoomNote,
  roomLink,
  RoomGoneError,
  splitForZip,
  takeFromRoom,
  uploadToRoom,
  type RoomInfo,
  type RoomPhoto,
} from "@/lib/room";

const INPUT_ID = "room-input";
const FILES_INPUT_ID = "room-files-input";
/** 방 정보를 다시 읽는 간격. 다른 사람이 올린 사진 수가 따라온다. */
const REFRESH_MS = 20_000;

type Progress = { kind: "up" | "down" | "take"; done: number; total: number };

function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1000 ? `${(mb / 1024).toFixed(1)}GB` : `${Math.max(1, Math.round(mb)).toLocaleString()}MB`;
}

/** 같이 간 사람들이 사진을 올리고, 모인 사진을 한꺼번에 받는 화면 (D29) */
export default function Room({
  roomId,
  onPick,
}: {
  roomId: string;
  /** 방에 모인 사진을 가져와서 바로 고르러 갈 때 */
  onPick: (files: File[]) => void;
}) {
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [gone, setGone] = useState(false);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [notes, setNotes] = useState<string[]>(() => {
    const note = readRoomNote(roomId);
    return note ? [note] : [];
  });
  const [copied, setCopied] = useState(false);
  // 폰에는 내가 찍은 사진이 이미 있으니 빼고 받는 것이 기본이다. 컴퓨터에서는 전부 받는다.
  const [withoutMine, setWithoutMine] = useState(
    () => window.matchMedia("(pointer: coarse)").matches,
  );
  const android = useSyncExternalStore(subscribeNothing, readAndroid, readAndroidOnServer);
  const inputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const busy = progress !== null;

  // 방 정보를 읽는다. reloads가 바뀌면 바로 다시 읽고, 그 뒤로는 일정 간격으로 읽는다.
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    let alive = true;
    function load() {
      loadRoom(roomId).then(
        (next) => {
          if (!alive) return;
          setInfo(next);
          setFailed(false);
        },
        (error: unknown) => {
          if (!alive) return;
          if (error instanceof RoomGoneError) setGone(true);
          else setFailed(true);
        },
      );
    }
    load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [roomId, reloads]);

  // 올리거나 받는 중에 창을 닫으려 하면 한 번 묻는다.
  useEffect(() => {
    if (!busy) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  async function upload(files: File[]) {
    if (inputRef.current) inputRef.current.value = "";
    if (filesInputRef.current) filesInputRef.current.value = "";
    if (files.length === 0 || busy) return;
    setNotes([]);
    setProgress({ kind: "up", done: 0, total: files.length });
    try {
      const result = await uploadToRoom(roomId, files, (done, total) =>
        setProgress({ kind: "up", done, total }),
      );
      const lines: string[] = [];
      if (result.uploaded > 0) lines.push(`${result.uploaded.toLocaleString()}장을 올렸어요`);
      if (result.already > 0) {
        lines.push(`이미 방에 있는 사진 ${result.already.toLocaleString()}장은 다시 올리지 않았어요`);
      }
      if (result.roomFull > 0) {
        lines.push(
          `방에는 ${(info?.maxPhotos ?? 300).toLocaleString()}장까지 올릴 수 있어서 ${result.roomFull.toLocaleString()}장은 올리지 못했어요`,
        );
      }
      if (result.storageFull > 0) {
        lines.push(`저장 공간이 꽉 차서 ${result.storageFull.toLocaleString()}장은 올리지 못했어요`);
      }
      if (result.badFile > 0) {
        lines.push(`사진이 아니거나 25MB보다 큰 파일 ${result.badFile.toLocaleString()}개는 올리지 않았어요`);
      }
      if (result.failed > 0) {
        lines.push(`${result.failed.toLocaleString()}장은 올리지 못했어요. 다시 올려 주세요`);
      }
      setNotes(lines);
    } catch (error) {
      if (error instanceof RoomGoneError) setGone(true);
      else setNotes(["올리다가 멈췄어요. 인터넷을 확인하고 다시 올려 주세요. 올라간 사진은 그대로 있어요"]);
    } finally {
      setProgress(null);
      setReloads((count) => count + 1);
    }
  }

  const photos = info?.photos ?? [];
  const mineCount = photos.filter((photo) => photo.mine).length;
  const wanted = withoutMine ? photos.filter((photo) => !photo.mine) : photos;
  const wantedBytes = wanted.reduce((sum, photo) => sum + photo.size, 0);
  const zipCount = splitForZip(wanted).length;
  /** 같이 간 사람이 고른 사진. 있으면 이것만 따로 받을 수 있다. (D30) */
  const best = photos.filter((photo) => photo.picked);
  const bestBytes = best.reduce((sum, photo) => sum + photo.size, 0);

  async function download(list: RoomPhoto[], label?: string) {
    if (list.length === 0 || busy) return;
    setNotes([]);
    setProgress({ kind: "down", done: 0, total: list.length });
    try {
      const missed = await downloadFromRoom(
        roomId,
        list,
        (done, total) => setProgress({ kind: "down", done, total }),
        label,
      );
      setNotes(
        missed > 0
          ? [`${missed.toLocaleString()}장은 받지 못했어요. 다시 눌러 주세요`]
          : [`${list.length.toLocaleString()}장을 받았어요. 원래 파일 그대로예요`],
      );
    } catch (error) {
      if (error instanceof RoomGoneError) setGone(true);
      else setNotes(["받다가 멈췄어요. 인터넷을 확인하고 다시 눌러 주세요"]);
    } finally {
      setProgress(null);
    }
  }

  // 고를 때는 내가 올린 사진도 같이 봐야 해서 방의 사진을 모두 가져온다.
  async function pick() {
    if (photos.length === 0 || busy) return;
    setNotes([]);
    setProgress({ kind: "take", done: 0, total: photos.length });
    try {
      const taken = await takeFromRoom(roomId, photos, (done, total) =>
        setProgress({ kind: "take", done, total }),
      );
      if (taken.missed > 0) {
        setNotes([`${taken.missed.toLocaleString()}장을 가져오지 못했어요. 다시 눌러 주세요`]);
        return;
      }
      onPick(taken.files);
    } catch (error) {
      if (error instanceof RoomGoneError) setGone(true);
      else setNotes(["가져오다가 멈췄어요. 인터넷을 확인하고 다시 눌러 주세요"]);
    } finally {
      setProgress(null);
    }
  }

  async function share() {
    const url = roomLink(roomId);
    if (window.matchMedia("(pointer: coarse)").matches && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "트립픽", text: "여행 사진 여기에 올려 줘", url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setNotes([`링크를 복사하지 못했어요. 주소창의 주소를 보내 주세요`]);
    }
  }

  if (gone) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4">
        <p className="text-center text-[17px] font-semibold">방이 없거나 지워졌어요</p>
        <p className="mt-2 text-center text-sm leading-5 text-sub">
          방은 만든 지 7일 뒤에 사진과 함께 지워져요
        </p>
        <button
          type="button"
          onClick={leaveRoom}
          className="mt-6 h-[52px] rounded-xl bg-raised text-base font-medium transition-colors duration-150 ease-soft active:bg-pressed"
        >
          처음 화면으로
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-6 pt-5">
      <input
        ref={inputRef}
        id={INPUT_ID}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        disabled={busy}
        onChange={(event) => upload(Array.from(event.target.files ?? []))}
      />
      {android && (
        <input
          ref={filesInputRef}
          id={FILES_INPUT_ID}
          type="file"
          accept="image/*,text/plain"
          multiple
          className="sr-only"
          disabled={busy}
          onChange={(event) => upload(Array.from(event.target.files ?? []))}
        />
      )}

      <header className="flex items-center justify-between">
        <p className="text-[17px] font-semibold">트립픽</p>
        <button
          type="button"
          onClick={leaveRoom}
          disabled={busy}
          className="h-9 rounded-[10px] px-2 text-[13px] font-medium text-sub transition-colors duration-150 ease-soft active:bg-pressed disabled:opacity-40"
        >
          방 나가기
        </button>
      </header>

      <h1 className="mt-7 text-[26px] font-semibold leading-[34px] tracking-[-0.02em]">
        같이 모으는 방
      </h1>
      <p className="mt-2 text-[15px] leading-[22px] text-sub">
        같이 간 사람들에게 링크를 보내고 각자 찍은 사진을 올려요. 다 모이면 한꺼번에 받아요
      </p>

      <div className="mt-5 rounded-2xl bg-raised px-4 py-4">
        <p data-testid="room-count" className="text-[32px] font-semibold leading-10 tabular-nums">
          {info ? `${photos.length.toLocaleString()}장` : " "}
        </p>
        <p data-testid="room-people" className="mt-1 text-sm leading-5 text-sub tabular-nums">
          {!info
            ? failed
              ? "방을 불러오지 못했어요. 인터넷을 확인해 주세요"
              : "방을 불러오는 중이에요"
            : photos.length === 0
              ? "아직 올라온 사진이 없어요"
              : `${info.people.toLocaleString()}명이 올렸어요. 내가 올린 사진 ${mineCount.toLocaleString()}장`}
        </p>
      </div>

      {progress ? (
        <div className="mt-5">
          <p role="status" className="text-center text-[15px] text-sub">
            <span className="block text-[26px] font-semibold leading-9 tabular-nums text-ink">
              {progress.done.toLocaleString()} / {progress.total.toLocaleString()}장
            </span>
            {progress.kind === "up"
              ? "사진을 올리는 중이에요"
              : progress.kind === "down"
                ? "사진을 받는 중이에요"
                : "고를 사진을 가져오는 중이에요"}
          </p>
          <div className="mt-4 h-1 overflow-hidden rounded-full bg-raised">
            <div
              className="h-full origin-left rounded-full bg-ink transition-transform duration-300 ease-soft"
              style={{ transform: `scaleX(${progress.done / Math.max(1, progress.total)})` }}
            />
          </div>
          <p className="mt-3 text-center text-xs leading-4 text-muted">
            끝날 때까지 이 화면을 켜 두세요
          </p>
        </div>
      ) : (
        <>
          {notes.length > 0 && (
            <ul data-testid="room-notes" className="mt-4 flex flex-col gap-1 text-[13px] leading-5 text-sub tabular-nums">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}

          {best.length > 0 && (
            <div data-testid="room-best" className="mt-5 rounded-2xl border border-line px-4 py-4">
              <p className="text-[17px] font-semibold">고른 사진이 올라왔어요</p>
              <p className="mt-1 text-sm leading-5 text-sub tabular-nums">
                같이 간 사람이 고른 {best.length.toLocaleString()}장이에요. {formatSize(bestBytes)},
                원래 파일 그대로 받아요
              </p>
              <button
                type="button"
                data-testid="room-best-download"
                onClick={() => download(best, "고른사진")}
                className="mt-3 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-ink text-base font-semibold tabular-nums text-white transition-transform duration-150 ease-soft active:scale-[0.98]"
              >
                <DownloadIcon size={18} />
                고른 사진 {best.length.toLocaleString()}장 받기
              </button>
            </div>
          )}

          <div className="mt-5 flex flex-col gap-2">
            <label
              htmlFor={INPUT_ID}
              className="flex h-[52px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-accent text-base font-semibold text-white transition-transform duration-150 ease-soft active:scale-[0.98]"
            >
              <PlusIcon size={18} />
              사진 올리기
            </label>
            {android && (
              <label
                htmlFor={FILES_INPUT_ID}
                className="flex h-11 cursor-pointer items-center justify-center rounded-xl text-[14px] font-medium text-sub transition-colors duration-150 ease-soft active:bg-pressed"
              >
                100장보다 많으면 파일에서 고르기
              </label>
            )}
            <button
              type="button"
              onClick={share}
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-raised text-[15px] font-medium transition-colors duration-150 ease-soft active:bg-pressed"
            >
              <ShareIcon size={18} />
              {copied ? "링크를 복사했어요" : "링크 보내기"}
            </button>
          </div>

          {photos.length > 0 && (
            <div className="mt-6 border-t border-line pt-5">
              <label className="flex cursor-pointer items-center gap-3 text-[15px] leading-5">
                <input
                  type="checkbox"
                  checked={withoutMine}
                  onChange={(event) => setWithoutMine(event.target.checked)}
                  className="size-5 accent-ink"
                />
                내가 올린 사진은 빼고 받기
              </label>
              <button
                type="button"
                data-testid="room-download"
                onClick={() => download(wanted)}
                disabled={wanted.length === 0}
                className="mt-3 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-ink text-base font-semibold text-white transition-transform duration-150 ease-soft active:scale-[0.98] disabled:opacity-40"
              >
                <DownloadIcon size={18} />
                {wanted.length.toLocaleString()}장 받기
              </button>
              <p className="mt-2 text-center text-xs leading-4 text-muted tabular-nums">
                {wanted.length === 0
                  ? "다른 사람이 올린 사진이 아직 없어요"
                  : zipCount > 1
                    ? `${formatSize(wantedBytes)}, zip ${zipCount}개로 나눠서 받아요`
                    : `${formatSize(wantedBytes)}, zip 한 파일로 받아요`}
              </p>
              <button
                type="button"
                data-testid="room-pick"
                onClick={pick}
                className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-raised text-[15px] font-medium transition-colors duration-150 ease-soft active:bg-pressed"
              >
                <HeartIcon size={18} />
                모인 사진 {photos.length.toLocaleString()}장 바로 고르기
              </button>
            </div>
          )}
        </>
      )}

      <p className="mt-auto flex items-start justify-center gap-2 pt-8 text-xs leading-4 text-muted">
        <LockIcon size={16} />
        <span>
          방에 올린 사진은 링크를 아는 사람만 받을 수 있어요.
          {info ? ` ${formatShortDay(Date.parse(info.expiresAt))}에 방과 사진이 지워져요` : ""}
        </span>
      </p>
    </main>
  );
}
